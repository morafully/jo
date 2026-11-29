import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { History, DOC, addClosed, claudeTitle, claudeHead, codexHead, codexNames, folderOf } from '../server/history.js';

const DAY = 86400000;
const line = (o) => JSON.stringify(o);

test('the closed list: newest first, one row per conversation, nothing past 30 days, at most 200', () => {
  const now = 100 * DAY;
  const old = [
    { agent: 'claude', sid: 'a', cwd: '/p', at: now - DAY },
    { agent: null, sid: null, cwd: '/p', at: now - 2 * DAY },
    { agent: 'codex', sid: 'b', cwd: '/p', at: now - 31 * DAY },
  ];
  const list = addClosed(old, { agent: 'claude', sid: 'a', cwd: '/q', at: now }, now);
  assert.deepEqual(list.map((e) => [e.sid, e.cwd]), [['a', '/q'], [null, '/p']]);
  // Shells have no conversation: two closed shells are two rows.
  assert.equal(addClosed(list, { agent: null, sid: null, cwd: '/p', at: now }, now).length, 3);
  const many = Array.from({ length: 250 }, (_, i) => ({ agent: 'claude', sid: `s${i}`, cwd: '/p', at: now - i }));
  assert.equal(addClosed(many, { agent: 'claude', sid: 'new', cwd: '/p', at: now }, now).length, 200);
});

test("Claude's title: the name you gave, else its own, else your last prompt; a cut first line is skipped", () => {
  const tail = ['ype":"ai-title","aiTitle":"cut"}', line({ type: 'last-prompt', lastPrompt: '修一下\n第二行' }), line({ type: 'ai-title', aiTitle: 'Jo 改名' })].join('\n');
  assert.equal(claudeTitle(tail), 'Jo 改名');
  assert.equal(claudeTitle(tail + '\n' + line({ type: 'custom-title', customTitle: '【进行中】Jo' })), '【进行中】Jo');
  assert.equal(claudeTitle(line({ type: 'last-prompt', lastPrompt: '修一下\n第二行' })), '修一下');
  assert.equal(claudeTitle(line({ type: 'user', message: { content: 'x' } })), '');
});

test('which Claude conversations you typed into, and where', () => {
  const head = [line({ type: 'mode', mode: 'x' }), line({ type: 'user', cwd: '/p', entrypoint: 'cli' })].join('\n');
  assert.deepEqual(claudeHead(head), { cwd: '/p', typed: true });
  assert.deepEqual(claudeHead(line({ type: 'user', cwd: '/p', entrypoint: 'sdk-cli' })), { cwd: '/p', typed: false });
  assert.equal(claudeHead(line({ type: 'mode' })), null);
});

test('Codex: the TUI counts, exec and the desktop app do not; the first prompt stands in for a name', () => {
  const meta = (originator) => line({ type: 'session_meta', payload: { id: 'c1', cwd: '/p', originator } });
  const ask = line({ type: 'event_msg', payload: { type: 'user_message', message: '查一下\n细节' } });
  assert.deepEqual(codexHead([meta('codex-tui'), ask].join('\n')), { sid: 'c1', cwd: '/p', typed: true, prompt: '查一下' });
  assert.equal(codexHead(meta('codex_exec')).typed, false);
  assert.equal(codexHead(meta('Codex Desktop')).typed, false);
  const names = codexNames([line({ id: 'c1', thread_name: '旧名' }), line({ id: 'c1', thread_name: '新名' })].join('\n'));
  assert.equal(names.get('c1'), '新名');
});

// A core with one document, versioned as herdr-core's doc.get / doc.set are.
function docCore() {
  const hc = { value: null, version: 0, sets: 0 };
  hc.call = async (method, params) => {
    assert.equal(params.name, DOC);
    if (method === 'doc.get') return { value: hc.value, version: hc.version };
    if (method === 'doc.set') {
      if (params.version !== hc.version) throw Object.assign(new Error('conflict'), { kind: 'conflict' });
      hc.sets++;
      hc.value = params.value;
      return { version: ++hc.version };
    }
  };
  return hc;
}

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jo-history-'));
  const work = path.join(root, 'work');
  const proj = path.join(root, 'claude', 'projects', '-work');
  fs.mkdirSync(work);
  fs.mkdirSync(proj, { recursive: true });
  const write = (sid, lines) => fs.writeFileSync(path.join(proj, `${sid}.jsonl`), lines.map(line).join('\n') + '\n');
  write('closed-1', [{ type: 'user', cwd: work, entrypoint: 'cli' }, { type: 'ai-title', aiTitle: '关掉的那个' }]);
  write('open-1', [{ type: 'user', cwd: work, entrypoint: 'cli' }, { type: 'ai-title', aiTitle: '还开着的' }]);
  write('other-1', [{ type: 'user', cwd: work, entrypoint: 'cli' }, { type: 'ai-title', aiTitle: '别处的对话' }]);
  write('script-1', [{ type: 'user', cwd: work, entrypoint: 'sdk-cli' }, { type: 'last-prompt', lastPrompt: '别处的脚本' }]);
  const sessions = {
    list: () => [{ id: 't1' }],
    sessionId: (id) => (id === 't1' ? 'open-1' : null),
    claudeTranscript: (sid) => path.join(proj, `${sid}.jsonl`),
    codexTranscript: () => null,
  };
  const hc = docCore();
  const h = new History({ hc, sessions, config: { claudeDirs: [path.join(root, 'claude')] } });
  return { root, work, hc, h };
}

test('the history keeps ids and folders, shows titles from the transcripts, and hands the page keys only', async (t) => {
  const { root, work, hc, h } = fixture();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  process.env.CODEX_HOME = path.join(root, 'no-codex');
  const now = Date.now();
  await h.record({ agent: 'claude', sid: 'closed-1', flags: ['--dangerously-skip-permissions'], cwd: work, at: now - 3 });
  await h.record({ agent: 'claude', sid: 'open-1', flags: [], cwd: work, at: now - 2 });
  await h.record({ agent: null, sid: null, flags: [], cwd: path.join(root, 'gone'), at: now - 1 });
  assert.equal(JSON.stringify(hc.value).includes('关掉的那个'), false);

  // Empty query: only what was closed here, minus what is open again and folders that are gone.
  const plain = await h.list('');
  assert.deepEqual(plain.map((r) => [r.kind, r.title]), [['closed', '关掉的那个']]);
  assert.equal(JSON.stringify(plain).includes('closed-1'), false);

  // A query also finds conversations you typed into elsewhere; a script's run is not one.
  const found = await h.list('对话');
  assert.deepEqual(found.map((r) => [r.kind, r.title]), [['other', '别处的对话']]);
  assert.deepEqual((await h.list('别处')).map((r) => r.title), ['别处的对话']);

  // Opening a closed row takes it off the list; a key works once.
  const [row] = await h.list('');
  const e = await h.take(row.key);
  assert.deepEqual([e.agent, e.sid, e.flags, e.cwd], ['claude', 'closed-1', ['--dangerously-skip-permissions'], fs.realpathSync(work)]);
  assert.equal(await h.take(row.key), null);
  assert.deepEqual((await h.list('')).map((r) => r.title), []);
});

test('changes to the document go one at a time, so a forget never lands before its record', async () => {
  const hc = docCore();
  const h = new History({ hc, sessions: {}, config: {} });
  const e = { agent: null, sid: null, flags: [], cwd: '/p', at: Date.now() };
  await Promise.all([h.record(e), h.forget(e)]);
  assert.deepEqual(hc.value, []);
  assert.equal(hc.sets, 2);
});

test('a renamed project: its old link shows the new folder, and with the link gone Claude still files it there', (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'jo-folder-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const now = path.join(root, 'jo');
  fs.mkdirSync(now);
  fs.symlinkSync('jo', path.join(root, 'jolin'));
  assert.equal(folderOf(path.join(root, 'jolin'), null, () => []), now);
  fs.unlinkSync(path.join(root, 'jolin'));
  const filed = path.join('/c/projects', now.replace(/[^A-Za-z0-9]/g, '-'), 's.jsonl');
  assert.equal(folderOf(path.join(root, 'jolin'), filed, () => [root, now]), now);
  assert.equal(folderOf(path.join(root, 'jolin'), '/c/projects/-elsewhere/s.jsonl', () => [now]), null);
  assert.equal(folderOf(path.join(root, 'jolin'), null, () => [now]), null);
});

test('a row closed under a linked folder still comes off the list when it opens', async (t) => {
  const { root, work, hc, h } = fixture();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  process.env.CODEX_HOME = path.join(root, 'no-codex');
  fs.symlinkSync('work', path.join(root, 'link'));
  await h.record({ agent: null, sid: null, flags: [], cwd: path.join(root, 'link'), at: Date.now() });
  const [row] = await h.list('');
  assert.equal(row.cwd, fs.realpathSync(work));
  assert.equal(row.group, path.basename(work).replace(/^./, (c) => c.toUpperCase()));
  assert.equal((await h.take(row.key)).cwd, fs.realpathSync(work));
  assert.deepEqual(hc.value, []);
});
