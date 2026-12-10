import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { view, applyEvent, groupName, tildify, Sessions, L, ordered, between } from '../server/sessions.js';

const home = os.homedir();
const claudeFg = { argv: ['claude', '--dangerously-skip-permissions'], name: '2.1.311', pid: 501, cwd: '/tmp/p' };
const zshFg = { argv: ['/bin/zsh', '-l'], name: 'zsh', pid: 400, cwd: '/tmp/p' };
const term = (over = {}) => ({ address: 't1', state: 'live', pid: 400, cwd: '/tmp/p', title: '', labels: {}, created_ms: 1, ...over });

test('a running agent names its row; after it exits the last name stays', () => {
  const running = term({ foreground: claudeFg, status: { app: 'claude-code', state: 'idle' }, title: '✳ 改表换表', labels: { [L.last]: '旧名' } });
  assert.equal(view(running).title, '改表换表');
  assert.equal(view(running, { claudeName: '【进行中】改表换表【未沉淀】' }).title, '【进行中】改表换表【未沉淀】');
  assert.equal(view(term({ foreground: claudeFg, status: { app: 'claude-code', state: 'idle' }, title: 'Claude Code' })).title, '新会话');
  assert.equal(view(term({ foreground: zshFg, labels: { [L.last]: '改表换表' } })).title, '改表换表');
  assert.equal(view(term({ foreground: { ...zshFg, cwd: home + '/Projects/x' } })).title, '~/Projects/x');
  assert.equal(view(term({ foreground: claudeFg, labels: { [L.title]: '手动名' } })).title, '手动名');
});

test('a prefix stands before the title as Otty shows it; renaming edits the title alone', () => {
  const v = view(term({ foreground: zshFg, labels: { [L.title]: '手动名', [L.prefix]: 'dev' } }));
  assert.deepEqual([v.title, v.bare, v.prefix], ['dev: 手动名', '手动名', 'dev']);
  assert.equal(view(term({ foreground: zshFg, labels: { [L.title]: '手动名' } })).title, '手动名');
});

test('a mark set by hand is processing or failed, nothing else', () => {
  assert.equal(view(term({ labels: { [L.mark]: 'failed' } })).mark, 'failed');
  assert.equal(view(term({ labels: { [L.mark]: 'processing' } })).mark, 'processing');
  assert.equal(view(term({ labels: { [L.mark]: 'whatever' } })).mark, null);
  assert.equal(view(term()).mark, null);
});

test('a hand mark holds until the agent changes state after it, and the later one has the say', () => {
  // Marked at 2000.
  const marked = (rec, labels = { [L.marked]: '2000' }) => hooked(rec, { labels: { [L.hook]: hookRec(rec), [L.mark]: 'processing', ...labels } });
  // The turn ended at 1000, before the mark: the mark shows. More tool calls in the same state are no change.
  assert.equal(view(marked({ state: 'done' }), { attentionAt: 1000 }).mark, 'processing');
  assert.equal(view(marked({ state: 'working', at: 3000 }), { stateAt: 1000 }).mark, 'processing');
  // The turn ended, or Jo saw the state change, at 3000: the agent's state shows.
  assert.equal(view(marked({ state: 'done', at: 3000 }), { attentionAt: 3000 }).mark, null);
  assert.equal(view(marked({ state: 'working', at: 3000 }), { stateAt: 3000 }).mark, null);
  // A mark with no time of its own is older than any change.
  assert.equal(view(marked({ state: 'done' }, {}), { attentionAt: 1000 }).mark, null);
});

test('a hand mark that gave way is taken off its labels, so a restart does not bring it back', async () => {
  const hc = fakeHc();
  const s = new Sessions({ hc, config: { autoResume: false, claudeDirs: [] } });
  s.start();
  const now = Date.now();
  const labels = { [L.hook]: hookRec({ state: 'done', at: now - 5000 }), [L.mark]: 'processing', [L.marked]: String(now - 4000) };
  hc.sub.emit('snapshot', [hooked({}, { labels, status_ms: now - 5000 })]);
  assert.equal(s.get('t1').mark, 'processing');
  hc.sub.emit('event', { type: 'labels', terminal: 't1', data: { labels: { ...labels, [L.hook]: hookRec({ state: 'working', at: now }) } } });
  assert.equal(s.get('t1').mark, null);
  await settle();
  assert.ok(hc.calls.some(([m, p]) => m === 'terminal.label' && p.labels[L.mark] === ''));
  // A mark still standing is left alone.
  const hc2 = fakeHc();
  const s2 = new Sessions({ hc: hc2, config: { autoResume: false, claudeDirs: [] } });
  s2.start();
  hc2.sub.emit('snapshot', [hooked({}, { labels, status_ms: now - 5000 })]);
  hc2.sub.emit('event', { type: 'title', terminal: 't1', data: { title: 'x' } });
  await settle();
  assert.ok(!hc2.calls.some(([m, p]) => m === 'terminal.label' && L.mark in p.labels));
  s.stop();
  s2.stop();
});

test('which AI shows as a tag only while it runs', () => {
  assert.equal(view(term({ foreground: claudeFg, status: { app: 'claude-code', state: 'working' } })).agentLabel, 'Claude');
  assert.equal(view(term({ foreground: zshFg, status: { app: 'claude-code', state: 'done' } })).agentLabel, null);
});

test('done or blocked is unread until someone looks after it happened', () => {
  const t = term({ foreground: claudeFg, status: { app: 'claude-code', state: 'done' }, labels: { [L.seen]: '1000' } });
  assert.equal(view(t, { attentionAt: 2000 }).unread, true);
  assert.equal(view(t, { attentionAt: 500 }).unread, false);
  assert.equal(view(t, { attentionAt: 2000, seenAt: 2500 }).unread, false);
  const working = term({ foreground: claudeFg, status: { app: 'claude-code', state: 'working' } });
  assert.equal(view(working, { attentionAt: 2000 }).unread, false);
});

test('a dialog read off the screen is the reason only until the program reports', () => {
  const trusting = term({ foreground: claudeFg, status: null });
  assert.deepEqual([view(trusting, { local: { blocked: 'Is this a project you trust?' } }).state, view(trusting, { local: { blocked: 'Is this a project you trust?' } }).msg], ['blocked', 'Is this a project you trust?']);
  const asking = term({ foreground: claudeFg, status: { app: 'claude-code', state: 'blocked' } });
  assert.equal(view(asking, { local: { blocked: 'Is this a project you trust?' } }).msg, '');
});

test('a recovered terminal (new root pid, no agent) is resumable', () => {
  const resume = 'claude:abc:300:--dangerously-skip-permissions';
  assert.equal(view(term({ pid: 400, foreground: zshFg, labels: { [L.resume]: resume } })).resumable, 'claude');
  assert.equal(view(term({ pid: 300, foreground: zshFg, labels: { [L.resume]: resume } })).resumable, null);
  assert.equal(view(term({ pid: null, foreground: null })).recovering, true);
});

test('groups are folders named the Otty way', () => {
  assert.equal(groupName('/Users/x/Projects/side_project_notes'), 'Side_project_notes');
  assert.equal(groupName(home), '~');
  assert.equal(tildify(home + '/a'), '~/a');
  // Under a hidden folder the name stays as it is, so it never reads like the Claude tag.
  assert.equal(groupName(home + '/.config/claude'), 'claude');
  assert.equal(groupName(home + '/.claude'), '.claude');
});

// A hook record as `jo hook` writes it into `jo.hook`.
const hookRec = (over = {}) => JSON.stringify({ agent: 'claude', pid: 501, sid: 'a4e367c3-b24d-49d8-8b23-e92e01a6dc2a', state: 'working', at: 1000, tool: '', bg: 0, why: '', todo: null, tasks: null, transcript: '', ...over });
const hooked = (rec, over = {}) => term({ foreground: claudeFg, status: { app: 'claude-code', state: 'done' }, labels: { [L.hook]: hookRec(rec) }, ...over });

test('a hook record outranks 7501 while it is the latest news', () => {
  // Stopped with a background task: Claude's own 7501 already says done; the hook knows better.
  const bg = view(hooked({ state: 'working', bg: 1 }, { status_ms: 5000 }));
  assert.deepEqual([bg.state, bg.msg, bg.tool], ['working', '后台还有 1 个任务在跑', '']);
  const failed = view(hooked({ state: 'error', why: 'rate_limit' }, { status_ms: 5000 }));
  assert.deepEqual([failed.state, failed.msg], ['error', '限流或额度用完，稍后再试']);
  const tool = view(hooked({ state: 'working', tool: 'Bash', todo: [3, 7] }, { status: { app: 'claude-code', state: 'working' } }));
  assert.deepEqual([tool.state, tool.tool, tool.todo], ['working', 'Bash', { done: 3, total: 7 }]);
  // Esc stops a turn without a hook: 7501 said idle after the last hook, so 7501 wins.
  assert.equal(view(hooked({ state: 'working' }, { status: { app: 'claude-code', state: 'idle' }, status_ms: 2000 })).state, 'idle');
  assert.equal(view(hooked({ state: 'working' }, { status: { app: 'claude-code', state: 'idle' }, status_ms: 500 })).state, 'working');
  assert.equal(view(hooked({ state: 'blocked', why: 'question' }, { status: null })).msg, '在问你问题');
  // A record from an agent that has gone (another pid in front) is ignored.
  assert.equal(view(hooked({ state: 'working', bg: 1, pid: 999 })).state, 'done');
  assert.equal(view(hooked({ state: 'working', bg: 1 }, { foreground: zshFg })).state, null);
});

test('清除徽章 puts the agent\'s own state away until news after it', () => {
  // Stopped at 1000 with a background task still running, cleared at 2000: the state stays for the queue and
  // keep-awake, the badge goes.
  const cleared = (rec, over = {}) => hooked(rec, { ...over, labels: { [L.hook]: hookRec(rec), [L.cleared]: '2000' } });
  const bg = view(cleared({ state: 'working', bg: 1 }));
  assert.deepEqual([bg.state, bg.cleared], ['working', true]);
  // The next hook, the program's own word or a change of state Jo saw brings it back.
  assert.equal(view(cleared({ state: 'working', at: 3000 })).cleared, false);
  assert.equal(view(cleared({ state: 'blocked', why: 'question' }, { status: { app: 'claude-code', state: 'blocked' }, status_ms: 2500 })).cleared, false);
  assert.equal(view(cleared({ state: 'working', bg: 1 }), { stateAt: 2500 }).cleared, false);
  // Never cleared, or no agent: nothing to put away.
  assert.equal(view(hooked({ state: 'working', bg: 1 })).cleared, false);
  assert.equal(view(term({ foreground: zshFg, labels: { [L.cleared]: '2000' } })).cleared, false);
});

test('a cleared spinner with no time of its own comes back when the state changes', () => {
  const codexFg = { argv: ['node', '/u/.npm-global/bin/codex'], name: 'node', pid: 700, cwd: '/tmp/p' };
  const hc = fakeHc();
  const s = new Sessions({ hc, config: { autoResume: false, claudeDirs: [] } });
  s.start();
  hc.sub.emit('snapshot', [term({ foreground: codexFg, title: '⠋ thread', labels: { [L.cleared]: String(Date.now() - 1000) } })]);
  assert.deepEqual([s.get('t1').state, s.get('t1').cleared], ['working', true]);
  hc.sub.emit('event', { type: 'title', terminal: 't1', seq: 2, data: { title: 'thread' } });
  hc.sub.emit('event', { type: 'title', terminal: 't1', seq: 3, data: { title: '⠙ thread' } });
  assert.deepEqual([s.get('t1').state, s.get('t1').cleared], ['working', false]);
  s.stop();
});

test('the row says whether a session id is known, never the id itself', () => {
  const v = view(hooked({ state: 'done' }));
  assert.equal(v.hasSession, true);
  assert.equal(JSON.stringify(v).includes('a4e367c3'), false);
  assert.equal(view(term({ foreground: zshFg })).hasSession, false);
  assert.equal(view(term({ pid: 400, foreground: zshFg, labels: { [L.resume]: 'claude:abc:300' } })).hasSession, true);
});

test('hand-set unread marks and order keys come from labels', () => {
  assert.equal(view(term({ foreground: zshFg, labels: { [L.unread]: '1' } })).unread, true);
  assert.equal(view(term({ foreground: zshFg, labels: { [L.order]: '-2.5' } })).order, -2.5);
  assert.equal(view(term({ foreground: zshFg, labels: { [L.order]: 'x' } })).order, null);
});

const row = (id, group, created, over = {}) => ({ id, group, created, order: null, parent: null, ...over });

test('groups keep their place by their oldest session; inside one, new first unless ordered', () => {
  const rows = [row('a1', 'A', 1), row('b1', 'B', 2), row('a2', 'A', 3), row('b2', 'B', 4), row('a3', 'A', 5)];
  assert.deepEqual(ordered(rows).map((r) => r.id), ['a3', 'a2', 'a1', 'b2', 'b1']);
  // A move or a fork set a key: a1 between a3 and a2.
  const moved = rows.map((r) => (r.id === 'a1' ? { ...r, order: -4 } : r));
  assert.deepEqual(ordered(moved).map((r) => r.id), ['a3', 'a1', 'a2', 'b2', 'b1']);
  // Groups dragged into an order (`jo.groups`) go that way; a name with no rows is passed over.
  assert.deepEqual(ordered(rows, ['X', 'B']).map((r) => r.id), ['b2', 'b1', 'a3', 'a2', 'a1']);
  // A helper (`hc run` child) stays under the session that started it; in another group it is that
  // group's own newest row.
  const kids = [...rows, row('k1', 'A', 6, { parent: 'a1' }), row('k2', 'B', 7, { parent: 'a1' })];
  assert.deepEqual(ordered(kids).map((r) => r.id), ['a3', 'a2', 'a1', 'k1', 'k2', 'b2', 'b1']);
  assert.deepEqual([between(null, null), between(null, -5), between(-5, null), between(-5, -4)], [0, -6, -4, -4.5]);
  assert.equal(between(1, 1 + Number.EPSILON), null);
});

// A Sessions on a fake core, its terminals given as a snapshot.
function withTerms(terms) {
  const hc = fakeHc();
  const s = new Sessions({ hc, config: { autoResume: false, claudeDirs: [] } });
  s.start();
  hc.sub.emit('snapshot', terms);
  s.stop();
  return { s, hc };
}

test('a move lands between its new neighbours; across groups it is refused', async () => {
  const p = (id, created, cwd) => term({ address: id, created_ms: created, cwd, foreground: { ...zshFg, cwd } });
  const { s, hc } = withTerms([p('t1', 1000, '/tmp/p'), p('t2', 2000, '/tmp/p'), p('t3', 3000, '/tmp/p'), p('t4', 4000, '/tmp/q')]);
  assert.deepEqual(s.list().map((r) => r.id), ['t3', 't2', 't1', 't4']);
  assert.equal(await s.move('t1', 't2'), null);
  assert.deepEqual(hc.calls.at(-1), ['terminal.label', { terminal: 't1', labels: { [L.order]: '-2500' } }]);
  assert.equal(await s.move('t3', null), null);
  assert.equal(hc.calls.at(-1)[1].labels[L.order], '-999');
  assert.equal(await s.move('t1', 't4'), '只能在同一组里移动');
  // A fork goes right under its origin: between t2 (-2000) and t1 (-1000).
  assert.equal(await s.orderBelow('t2'), -1500);
  assert.equal(await s.orderBelow('t1'), -999);
  // ⌘T under the current row when the new folder is in its group; first in its own group otherwise.
  assert.equal(await s.orderBelow('t2', '/tmp/p'), -1500);
  assert.equal(await s.orderBelow('t2', '/tmp/q'), null);
});

test('a terminal just started is waited for, so `jo new --after` it goes under it, not first', async () => {
  const p = (id, created) => term({ address: id, created_ms: created, cwd: '/tmp/p', foreground: { ...zshFg, cwd: '/tmp/p' } });
  const hc = fakeHc();
  const s = new Sessions({ hc, config: { autoResume: false, claudeDirs: [] } });
  s.start();
  hc.sub.emit('snapshot', [p('t1', 1000)]);
  assert.equal(await s.arrived('t1'), true);
  // Before its event, t2 is unknown and a session under it would go first in the group.
  const coming = s.arrived('t2');
  assert.equal(await s.orderBelow('t2'), null);
  hc.sub.emit('event', { type: 'created', terminal: 't2', seq: 2, data: p('t2', 2000) });
  assert.equal(await coming, true);
  assert.equal(await s.orderBelow('t2'), -1500);
  assert.equal(await s.arrived('t3', 50), false);
  assert.equal(hc.sub.listenerCount('event'), 1);
  s.stop();
});

test('dividers belong to the group: one under its last row too, and rows move and close around them', async () => {
  const p = (id, created) => term({ address: id, created_ms: created, cwd: '/tmp/p', foreground: { ...zshFg, cwd: '/tmp/p' } });
  const { s, hc } = withTerms([p('t1', 1000), p('t2', 2000), p('t3', 3000)]);
  // A core that keeps documents, as `jo.dividers` is kept.
  let doc = { value: null, version: 0 };
  hc.call = async (method, params) => {
    hc.calls.push([method, params]);
    if (method === 'doc.get') return doc;
    if (method === 'doc.set') return (doc = { value: params.value, version: doc.version + 1 });
    return {};
  };
  const at = () => s.placedDividers().map((d) => d.before);
  // t3, t2, t1: under the last row, then under the first.
  assert.equal(await s.insertDivider('t1'), null);
  assert.deepEqual(at(), [null]);
  assert.equal(await s.insertDivider('t1'), '这一行下面已经有分隔符');
  assert.equal(await s.insertDivider('t3'), null);
  assert.deepEqual(at(), ['t2', null]);
  const [first, end] = s.placedDividers().map((d) => d.id);
  // A session opened under t3 stays above its divider; a row dropped before a divider lands above it.
  assert.equal(await s.orderBelow('t3'), -2750);
  assert.equal(await s.move('t1', first), null);
  assert.equal(hc.calls.at(-1)[1].labels[L.order], '-2750');
  // A divider moves among the rows; when its row closes, it shows above the next one.
  assert.equal(await s.moveDivider(end, 't2'), null);
  assert.deepEqual(at(), ['t2', 't2']);
  hc.sub.emit('event', { type: 'removed', terminal: 't2', seq: 9 });
  assert.deepEqual(at(), ['t1', 't1']);
  await s.setDivider(first, '已完成');
  assert.equal(s.placedDividers()[0].text, '已完成');
  await s.setDivider(end, null);
  assert.deepEqual(at(), ['t1']);
  // Another writer's change comes in with its event.
  doc = { value: [], version: doc.version + 1 };
  hc.sub.emit('event', { type: 'doc', seq: 10, data: { name: 'jo.dividers', version: doc.version } });
  await settle();
  assert.deepEqual(at(), []);
});

test('a project moves as a whole; with no rows it keeps its place, and a new project comes after', async () => {
  const p = (id, created, cwd) => term({ address: id, created_ms: created, cwd, foreground: { ...zshFg, cwd } });
  const { s, hc } = withTerms([p('t1', 1000, '/tmp/p'), p('t2', 2000, '/tmp/q'), p('t3', 3000, '/tmp/r'), p('t4', 4000, '/tmp/r')]);
  // A core that keeps documents by name.
  const docs = new Map();
  hc.call = async (method, params) => {
    hc.calls.push([method, params]);
    const doc = docs.get(params.name) || { value: null, version: 0 };
    if (method === 'doc.get') return doc;
    if (method === 'doc.set') return docs.set(params.name, { value: params.value, version: doc.version + 1 }).get(params.name);
    return {};
  };
  const groups = () => [...new Set(s.list().map((r) => r.group))];
  assert.deepEqual(groups(), ['P', 'Q', 'R']);
  assert.equal(await s.moveGroup('R', 'P'), null);
  assert.deepEqual(groups(), ['R', 'P', 'Q']);
  assert.deepEqual(s.list().map((r) => r.id), ['t4', 't3', 't1', 't2']);
  assert.equal(await s.moveGroup('R', null), null);
  assert.deepEqual(groups(), ['P', 'Q', 'R']);
  assert.equal(await s.moveGroup('P', 'X'), '没有这个项目');
  // Q closes, R moves to the top; when Q opens again it is back under P, and a new project comes last.
  hc.sub.emit('event', { type: 'removed', terminal: 't2', seq: 5 });
  assert.equal(await s.moveGroup('R', 'P'), null);
  assert.deepEqual(groups(), ['R', 'P']);
  hc.sub.emit('event', { type: 'created', terminal: 't5', seq: 6, data: p('t5', 5000, '/tmp/s') });
  hc.sub.emit('event', { type: 'created', terminal: 't2', seq: 7, data: p('t2', 6000, '/tmp/q') });
  assert.deepEqual(groups(), ['R', 'P', 'Q', 'S']);
  // Another writer's order comes in with its event; the groups it does not name go by their oldest session.
  docs.set('jo.groups', { value: ['S'], version: 9 });
  hc.sub.emit('event', { type: 'doc', seq: 8, data: { name: 'jo.groups', version: 9 } });
  await settle();
  assert.deepEqual(groups(), ['S', 'P', 'R', 'Q']);
});

test('a project renamed on its heading shows its new name everywhere; blank or its own gives the folder back', async () => {
  const p = (id, created, cwd) => term({ address: id, created_ms: created, cwd, foreground: { ...zshFg, cwd } });
  const { s, hc } = withTerms([p('t1', 1000, '/tmp/p'), p('t2', 2000, '/tmp/q')]);
  const docs = new Map();
  hc.call = async (method, params) => {
    hc.calls.push([method, params]);
    const doc = docs.get(params.name) || { value: null, version: 0 };
    if (method === 'doc.get') return doc;
    if (method === 'doc.set') return docs.set(params.name, { value: params.value, version: doc.version + 1 }).get(params.name);
    return {};
  };
  const sent = [];
  s.on('change', (list, dividers, names) => sent.push(names));
  assert.equal(await s.nameGroup('P', '豆包'), null);
  assert.deepEqual(s.names, [{ group: 'P', name: '豆包' }]);
  assert.equal(await s.nameGroup('Q', '另一个'), null);
  assert.equal(await s.nameGroup('P', '改了'), null);
  assert.deepEqual(docs.get('jo.names').value, [{ group: 'Q', name: '另一个' }, { group: 'P', name: '改了' }]);
  // The group keeps its own name, so its order and dividers stay with it.
  assert.deepEqual([...new Set(s.list().map((r) => r.group))], ['P', 'Q']);
  await settle();
  assert.deepEqual(sent.at(-1), s.names);
  assert.equal(await s.nameGroup('P', ''), null);
  assert.equal(await s.nameGroup('Q', 'Q'), null);
  assert.deepEqual(s.names, []);
  assert.equal(await s.nameGroup('X', '无'), '没有这个项目');
  // Another writer's names come in with their event.
  docs.set('jo.names', { value: [{ group: 'Q', name: '别处改的' }, { group: 1 }], version: 9 });
  hc.sub.emit('event', { type: 'doc', seq: 5, data: { name: 'jo.names', version: 9 } });
  await settle();
  assert.deepEqual(s.names, [{ group: 'Q', name: '别处改的' }]);
});

test('without hooks a Codex card is read from its conversation, found by the id Jo keeps', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jo-cx-'));
  const id = '01a223e3-e087-7070-acd5-fb7b052ac47b';
  const day = path.join(dir, 'sessions', '2026', '11', '29');
  fs.mkdirSync(day, { recursive: true });
  fs.mkdirSync(path.join(dir, 'sessions', '2026', '11', '28'));
  const reply = { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Codex 卡片测试完成。' }] } };
  fs.writeFileSync(path.join(day, `rollout-2026-11-29T04-41-06-${id}.jsonl`), JSON.stringify(reply) + '\n');
  const was = process.env.CODEX_HOME;
  process.env.CODEX_HOME = dir;
  try {
    const codexFg = { argv: ['node', '/u/.npm-global/bin/codex'], name: 'node', pid: 700, cwd: '/tmp/p' };
    const { s } = withTerms([term({ foreground: codexFg, labels: { [L.resume]: `codex:${id}:400` } })]);
    assert.deepEqual(await s.card('t1'), { lines: ['Codex 卡片测试完成。'] });
  } finally {
    if (was === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = was;
  }
});

test('a fork copies the conversation with the flags it ran with, in its folder', () => {
  const codexFg = { argv: ['node', '/u/.npm-global/bin/codex', '--yolo'], name: 'node', pid: 700, cwd: '/tmp/c' };
  const { s } = withTerms([
    hooked({ state: 'done' }, { address: 't1' }),
    term({ address: 't2', foreground: codexFg, labels: { [L.resume]: 'codex:01a2220d-a1a4-7bf0-a320-a642e80bc878:400:--yolo' } }),
    term({ address: 't3', foreground: zshFg }),
    term({ address: 't4', pid: 800, foreground: { ...zshFg, pid: 800 }, labels: { [L.resume]: 'claude:abc:300:--dangerously-skip-permissions', [L.dir]: '/tmp/r' } }),
  ]);
  assert.deepEqual(s.forkOf('t1'), { line: 'claude --dangerously-skip-permissions --resume a4e367c3-b24d-49d8-8b23-e92e01a6dc2a --fork-session', cwd: '/tmp/p' });
  assert.deepEqual(s.forkOf('t2'), { line: 'codex fork --yolo 01a2220d-a1a4-7bf0-a320-a642e80bc878', cwd: '/tmp/c' });
  assert.equal(s.forkOf('t3'), null);
  assert.deepEqual(s.forkOf('t4'), { line: 'claude --dangerously-skip-permissions --resume abc --fork-session', cwd: '/tmp/r' });
  assert.equal(s.sessionId('t1'), 'a4e367c3-b24d-49d8-8b23-e92e01a6dc2a');
  assert.equal(s.sessionId('t3'), null);
});

test('a closed row comes back in its folder, with its own name and its conversation', () => {
  const { s } = withTerms([
    hooked({ state: 'done' }, { address: 't1', labels: { [L.hook]: hookRec({ state: 'done' }), [L.title]: '【进行中】A', [L.order]: '-1500' } }),
    term({ address: 't3', foreground: { ...zshFg, cwd: '/tmp/now' }, labels: { [L.dir]: '/tmp/agent-was-here' } }),
    term({ address: 't4', pid: 800, foreground: { ...zshFg, pid: 800 }, labels: { [L.resume]: 'claude:abc:300:--dangerously-skip-permissions', [L.dir]: '/tmp/r' } }),
  ]);
  assert.deepEqual(s.closedOf('t1'), { cwd: '/tmp/p', title: '【进行中】A', line: 'claude --dangerously-skip-permissions --resume a4e367c3-b24d-49d8-8b23-e92e01a6dc2a', order: '-1500', agent: 'claude', sid: 'a4e367c3-b24d-49d8-8b23-e92e01a6dc2a', flags: ['--dangerously-skip-permissions'] });
  // A plain shell reopens where the shell was, not where an agent once ran.
  assert.deepEqual(s.closedOf('t3'), { cwd: '/tmp/now', title: '', line: '', order: null, agent: null, sid: null, flags: [] });
  assert.deepEqual(s.closedOf('t4'), { cwd: '/tmp/r', title: '', line: 'claude --dangerously-skip-permissions --resume abc', order: null, agent: 'claude', sid: 'abc', flags: ['--dangerously-skip-permissions'] });
  assert.equal(s.closedOf('t9'), null);
});

test('⌘T follows the shell: cwd is where the shell is, dir stays the folder an agent ran in', () => {
  const v = view(term({ foreground: { ...zshFg, cwd: '/tmp/now' }, labels: { [L.dir]: '/tmp/agent-was-here' } }));
  assert.equal(v.dir, '/tmp/agent-was-here');
  assert.equal(v.cwd, '/tmp/now');
});

test('looking clears a hand-set unread mark', async () => {
  const { s, hc } = withTerms([term({ foreground: zshFg, labels: { [L.unread]: '1' } })]);
  s.markSeen('t1');
  await new Promise((r) => setTimeout(r, 150));
  const call = hc.calls.find(([m]) => m === 'terminal.label');
  assert.equal(call[1].labels[L.unread], '');
});

test('events apply to the snapshot as the herdr-core API describes', () => {
  const map = new Map([['t1', term({ foreground: zshFg })]]);
  applyEvent(map, { type: 'title', terminal: 't1', data: { title: 'x' } });
  applyEvent(map, { type: 'status', terminal: 't1', data: { status: { state: 'working' }, records: {}, reported: true } });
  applyEvent(map, { type: 'foreground', terminal: 't1', data: claudeFg });
  applyEvent(map, { type: 'labels', terminal: 't1', data: { labels: { a: '1' } } });
  const t = map.get('t1');
  assert.deepEqual([t.title, t.status.state, t.reported, t.foreground.pid, t.labels.a], ['x', 'working', true, 501, '1']);
  applyEvent(map, { type: 'lost', terminal: 't1', data: { reason: 'signaled', exit_code: null, signal: 9 } });
  assert.equal(map.get('t1').pid, null);
  applyEvent(map, { type: 'created', terminal: 't2', data: term({ address: 't2' }) });
  applyEvent(map, { type: 'removed', terminal: 't1', data: {} });
  assert.deepEqual([...map.keys()], ['t2']);
});

function fakeHc() {
  const calls = [];
  const sub = new EventEmitter();
  sub.stop = () => {};
  return {
    calls,
    sub,
    subscribe: () => sub,
    call: async (method, params) => {
      calls.push([method, params]);
      return {};
    },
  };
}

const settle = () => new Promise((r) => setTimeout(r, 400));

test('a terminal that came back with a new shell gets its conversation reopened, once', async () => {
  const hc = fakeHc();
  const s = new Sessions({ hc, config: { autoResume: true, claudeDirs: [] } });
  s.start();
  const labels = { [L.resume]: 'claude:c787fa31-e672-4d60-bca9-0cbed569b10f:66432:--dangerously-skip-permissions' };
  hc.sub.emit('snapshot', [term({ pid: 76216, foreground: { ...zshFg, pid: 76216 }, labels })]);
  hc.sub.emit('event', { type: 'title', terminal: 't1', seq: 2, data: { title: '' } });
  await settle();
  s.stop();
  const sends = hc.calls.filter(([m]) => m === 'terminal.send');
  assert.equal(sends.length, 1);
  assert.equal(sends[0][1].text, 'claude --dangerously-skip-permissions --resume c787fa31-e672-4d60-bca9-0cbed569b10f');
  assert.ok(hc.calls.some(([m, p]) => m === 'terminal.label' && p.labels[L.resumed] === '76216'));
});

test('an agent that exited in the same shell leaves nothing to reopen', async () => {
  const hc = fakeHc();
  const s = new Sessions({ hc, config: { autoResume: true, claudeDirs: [] } });
  s.start();
  hc.sub.emit('snapshot', [
    term({ pid: 400, foreground: zshFg, labels: { [L.resume]: 'claude:abc:400', [L.dir]: '/tmp/agent-was-here' } }),
    // Its record already gone, only the folder left: the row goes back to the shell's folder too.
    term({ address: 't2', pid: 410, foreground: { ...zshFg, pid: 410 }, labels: { [L.dir]: '/tmp/agent-was-here' } }),
    // A recovered terminal keeps both until its conversation is reopened.
    term({ address: 't3', pid: 420, foreground: { ...zshFg, pid: 420 }, labels: { [L.resume]: 'claude:def:300', [L.dir]: '/tmp/r', [L.resumed]: '420' } }),
  ]);
  await settle();
  s.stop();
  const set = (id) => hc.calls.filter(([m, p]) => m === 'terminal.label' && p.terminal === id).map(([, p]) => p.labels);
  assert.equal(hc.calls.filter(([m]) => m === 'terminal.send').length, 0);
  assert.deepEqual(set('t1'), [{ [L.resume]: '', [L.dir]: '' }]);
  assert.deepEqual(set('t2'), [{ [L.dir]: '' }]);
  assert.deepEqual(set('t3'), []);
});

test("Coco keeps the conversation whose log it holds open; TRAE CLI Next and Doubao reopen the folder's latest", async () => {
  const hc = fakeHc();
  // `lsof -p <pid> -Ffn` as it came back for Coco 0.121.1 and TRAE CLI Next 0.217.0, both started as traecli.
  const lsof = {
    601: 'p601\nfcwd\nn/tmp/p\nftxt\nn/Users/u/.local/share/coco/coco\nftxt\nn/usr/lib/dyld\nf12\nn/Users/u/Library/Caches/coco/sessions/e322523c-5cd8-4095-99cc-5aba5e235357/session.log\n',
    602: 'p602\nfcwd\nn/tmp/p\nftxt\nn/Users/u/.local/share/traex/releases/0.217.0-aarch64-apple-darwin/traex\nftxt\nn/usr/lib/dyld\n',
  };
  const looked = [];
  const exec = (cmd, args) => (looked.push(args[1]), lsof[args[1]]);
  const s = new Sessions({ hc, config: { autoResume: false, claudeDirs: [], exec } });
  s.start();
  hc.sub.emit('snapshot', [
    term({ foreground: { argv: ['traecli', '-y'], name: 'traecli', pid: 601, cwd: '/tmp/p' } }),
    term({ address: 't2', pid: 410, foreground: { argv: ['traecli', '-y'], name: 'traecli', pid: 602, cwd: '/tmp/p' } }),
    term({ address: 't3', pid: 420, foreground: { argv: ['node', '/opt/homebrew/bin/doubao'], name: 'node', pid: 603, cwd: '/tmp/p' } }),
  ]);
  await settle();
  s.stop();
  const resume = (id) => hc.calls.filter(([m, p]) => m === 'terminal.label' && p.terminal === id).map(([, p]) => p.labels[L.resume]);
  assert.deepEqual(resume('t1'), ['trae:e322523c-5cd8-4095-99cc-5aba5e235357:400:-y']);
  assert.deepEqual(resume('t2'), ['traex::410:-y']);
  assert.deepEqual(resume('t3'), ['doubao::420']);
  assert.deepEqual(Object.fromEntries(s.list().map((r) => [r.id, [r.agent, r.agentLabel]])), { t1: ['trae', 'TRAE'], t2: ['traex', 'TRAE'], t3: ['doubao', '豆包'] });
  // Each program is looked up once, and Doubao's not at all.
  assert.deepEqual(looked, ['601', '602']);
});

test('the last prompt is read from the transcript into memory, and read again a moment later', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jo-tr-'));
  const file = path.join(dir, 'projects', '-tmp-p', 'a4e367c3-b24d-49d8-8b23-e92e01a6dc2a.jsonl');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const line = (text) => JSON.stringify({ type: 'user', message: { role: 'user', content: text } }) + '\n';
  fs.writeFileSync(file, line('第一句'));
  const hc = fakeHc();
  const s = new Sessions({ hc, config: { autoResume: false, claudeDirs: [dir] } });
  s.start();
  hc.sub.emit('snapshot', [hooked({ state: 'working', transcript: file })]);
  await new Promise((r) => setTimeout(r, 700));
  assert.equal(s.get('t1').prompt, '第一句');
  // Written after the last event: the second look finds it.
  fs.appendFileSync(file, line('第二句'));
  await new Promise((r) => setTimeout(r, 2600));
  assert.equal(s.get('t1').prompt, '第二句');
  // Nothing of it went into a label.
  assert.equal(JSON.stringify(hc.calls).includes('第'), false);
  // A transcript outside the agents' own folders is not read.
  const { s: other } = withTerms([hooked({ state: 'working', transcript: '/etc/passwd.jsonl' })]);
  assert.equal(other.transcriptOf(other.terms.get('t1'), 'claude', JSON.parse(hookRec({ transcript: '/etc/passwd.jsonl' }))), null);
  s.stop();
});

// A phone's 待处理 answers a dialog from the list: the server reads the screen when asked, and again before it presses
// anything, so an answer never lands on a dialog that moved on.
test('an answer from the list goes only to the dialog it was picked on, a key at a time', async () => {
  const dialog = (q) => ['', ` ${q}`, ' ❯ 1. 全量重跑', '   2. 只补昨天', '   3. 先不跑', '', ' Enter to select · ↑/↓ to navigate · Esc to cancel'].join('\n');
  let screens = [];
  const hc = fakeHc();
  hc.call = async (method, params) => {
    hc.calls.push([method, params]);
    return method === 'terminal.read' ? { text: screens.shift() } : {};
  };
  const s = new Sessions({ hc, config: { autoResume: false, claudeDirs: [] } });
  s.start();
  hc.sub.emit('snapshot', [term({ foreground: claudeFg, status: { app: 'claude-code', state: 'blocked' }, cols: 60 })]);
  screens = [dialog('今晚怎么跑？'), dialog('今晚怎么跑？')];
  const a = await s.ask('t1');
  assert.deepEqual([a.question, a.options.map((o) => o.label), a.selected], ['今晚怎么跑？', ['全量重跑', '只补昨天', '先不跑'], 0]);
  assert.deepEqual(await s.answer('t1', 2, a.key), { ok: true });
  assert.deepEqual(hc.calls.filter(([m]) => m === 'terminal.keys').map(([, p]) => p.keys[0]), ['down', 'down', 'enter']);

  // Another question by the time the finger lands: nothing is pressed.
  hc.calls.length = 0;
  screens = [dialog('明晚呢？')];
  assert.ok((await s.answer('t1', 1, a.key)).error);
  assert.equal(hc.calls.some(([m]) => m === 'terminal.keys'), false);

  // Not waiting on anything: no dialog to read, none to answer.
  hc.sub.emit('event', { type: 'status', terminal: 't1', seq: 9, data: { app: 'claude-code', state: 'working' } });
  hc.calls.length = 0;
  assert.equal(await s.ask('t1'), null);
  assert.ok((await s.answer('t1', 0, a.key)).error);
  assert.equal(hc.calls.length, 0);
  s.stop();
});
