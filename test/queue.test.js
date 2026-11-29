import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Sessions, view } from '../server/sessions.js';
import { Queue, QUEUE } from '../server/queue.js';

const claudeFg = { argv: ['claude'], name: '2.1.311', pid: 501, cwd: '/tmp/p' };
const zshFg = { argv: ['/bin/zsh', '-l'], name: 'zsh', pid: 400, cwd: '/tmp/p' };
const tick = (ms = 80) => new Promise((r) => setTimeout(r, ms));

// A stand-in core with one terminal: label writes come back later as a `labels` event, as herdr-core's do.
function core({ state = 'working', fg = claudeFg, labels = {} } = {}) {
  const sub = new EventEmitter();
  sub.stop = () => {};
  let seq = 1;
  const term = {
    address: 't1', state: 'live', pid: 400, cwd: '/tmp/p', title: '', reported: true, created_ms: 1,
    foreground: fg, status: state ? { app: 'claude-code', state } : null, labels: { 'jo.dir': '/tmp/p', ...labels },
  };
  const hc = {
    sub,
    term,
    sent: [],
    fail: null,
    subscribe: () => sub,
    call: async (method, params) => {
      if (method === 'terminal.send') {
        if (hc.fail) throw Object.assign(new Error(hc.fail), { kind: hc.fail });
        hc.sent.push(params.text);
      }
      if (method === 'terminal.label') {
        for (const [k, v] of Object.entries(params.labels)) v ? (term.labels[k] = v) : delete term.labels[k];
        const labels = { ...term.labels };
        setTimeout(() => sub.emit('event', { type: 'labels', terminal: 't1', seq: ++seq, data: { labels } }), 5);
      }
      return {};
    },
    status(state) {
      term.status = { app: 'claude-code', state };
      sub.emit('event', { type: 'status', terminal: 't1', seq: ++seq, data: { status: term.status, records: {}, reported: true } });
    },
    foreground(fg) {
      term.foreground = fg;
      sub.emit('event', { type: 'foreground', terminal: 't1', seq: ++seq, data: fg });
    },
    snapshot: () => sub.emit('snapshot', [structuredClone(term)]),
  };
  return hc;
}

async function setup(t, opts) {
  const hc = core(opts);
  const sessions = new Sessions({ hc, config: { autoResume: false, claudeDirs: [] } });
  t.after(() => sessions.stop());
  const logs = [];
  const queue = new Queue({ hc, sessions, log: (l) => logs.push(l) });
  sessions.start();
  hc.snapshot();
  await tick();
  return { hc, sessions, queue, logs };
}

test('the queue is a JSON array in its label; [] without one', () => {
  const term = (labels) => ({ address: 't1', state: 'live', pid: 400, foreground: zshFg, labels });
  assert.deepEqual(view(term({ [QUEUE]: '["沉淀一下","再跑一遍测试"]' })).queue, ['沉淀一下', '再跑一遍测试']);
  assert.deepEqual(view(term({})).queue, []);
  assert.deepEqual(view(term({ [QUEUE]: 'not json' })).queue, []);
});

test('lines are added, edited and removed in the label while the agent works, and nothing is typed', async (t) => {
  const { hc, sessions, queue } = await setup(t, { state: 'working' });
  // Back to back, before the core's labels event arrives: each change builds on the one before.
  assert.deepEqual(await queue.change('t1', { text: '沉淀一下' }), { queue: ['沉淀一下'] });
  assert.deepEqual(await queue.change('t1', { text: '再跑一遍测试' }), { queue: ['沉淀一下', '再跑一遍测试'] });
  assert.deepEqual(await queue.change('t1', { edit: 1, text: '跑测试' }), { queue: ['沉淀一下', '跑测试'] });
  assert.deepEqual(await queue.change('t1', { text: '第三条' }), { queue: ['沉淀一下', '跑测试', '第三条'] });
  assert.deepEqual(await queue.change('t1', { remove: 0 }), { queue: ['跑测试', '第三条'] });
  assert.deepEqual(await queue.change('t1', { remove: 2 }), { error: 'no such line' });
  assert.deepEqual(await queue.change('t1', { edit: 0, text: ' ' }), { error: 'text required' });
  assert.deepEqual(await queue.change('t1', {}), { error: 'text required' });
  assert.deepEqual(await queue.change('t9', { text: 'x' }), { error: 'not found' });
  await tick();
  assert.equal(hc.term.labels[QUEUE], '["跑测试","第三条"]');
  assert.deepEqual(sessions.get('t1').queue, ['跑测试', '第三条']);
  await queue.change('t1', { remove: 0 });
  await queue.change('t1', { remove: 0 });
  await tick();
  assert.equal(QUEUE in hc.term.labels, false);
  assert.deepEqual(sessions.get('t1').queue, []);
  assert.deepEqual(hc.sent, []);
});

test('the first line goes out when the turn ends, and the next only after the turn it started', async (t) => {
  const { hc, queue, logs } = await setup(t, { state: 'working' });
  await queue.change('t1', { text: '沉淀一下' });
  await queue.change('t1', { text: '再跑一遍测试' });
  await tick();
  hc.status('done');
  await tick();
  assert.deepEqual(hc.sent, ['沉淀一下']);
  assert.equal(hc.term.labels[QUEUE], '["再跑一遍测试"]');
  assert.ok(logs.includes('queue t1: sent'));
  // Still `done` until the agent reports the new turn: a line added now waits too.
  await queue.change('t1', { text: '第三条' });
  await tick();
  assert.deepEqual(hc.sent, ['沉淀一下']);
  hc.status('working');
  await tick();
  assert.deepEqual(hc.sent, ['沉淀一下']);
  hc.status('idle');
  await tick();
  assert.deepEqual(hc.sent, ['沉淀一下', '再跑一遍测试']);
  hc.status('working');
  await tick();
  hc.status('done');
  await tick();
  assert.deepEqual(hc.sent, ['沉淀一下', '再跑一遍测试', '第三条']);
  assert.equal(QUEUE in hc.term.labels, false);
});

test('a line added while the agent is idle or done goes out at once', async (t) => {
  for (const state of ['idle', 'done']) {
    const { hc, queue } = await setup(t, { state });
    assert.deepEqual(await queue.change('t1', { text: '沉淀一下' }), { queue: ['沉淀一下'] });
    await tick();
    assert.deepEqual(hc.sent, ['沉淀一下'], state);
    assert.equal(QUEUE in hc.term.labels, false);
  }
});

test('nothing is typed while blocked, on error, working or with no agent in front', async (t) => {
  for (const [state, fg] of [['blocked'], ['error'], ['working'], ['idle', zshFg]]) {
    const { hc, queue } = await setup(t, { state, fg });
    await queue.change('t1', { text: '沉淀一下' });
    await tick();
    assert.deepEqual(hc.sent, [], state);
  }
});

test('a turn that stops on a question keeps its queue until the turn really ends', async (t) => {
  const { hc, queue } = await setup(t, { state: 'working' });
  await queue.change('t1', { text: '沉淀一下' });
  hc.status('blocked');
  await tick();
  assert.deepEqual(hc.sent, []);
  hc.status('working');
  await tick();
  hc.status('done');
  await tick();
  assert.deepEqual(hc.sent, ['沉淀一下']);
});

test('a failed send keeps the line for the next try', async (t) => {
  const { hc, queue, logs } = await setup(t, { state: 'working' });
  await queue.change('t1', { text: '沉淀一下' });
  hc.fail = 'blocked';
  hc.status('done');
  await tick();
  assert.deepEqual(hc.sent, []);
  assert.ok(logs.includes('queue t1: blocked'));
  assert.equal(hc.term.labels[QUEUE], '["沉淀一下"]');
  hc.fail = null;
  hc.status('idle');
  await tick();
  assert.deepEqual(hc.sent, ['沉淀一下']);
});

test('after a restart the label is still there, and lines wait for the agent to be idle', async (t) => {
  // Jo starts over: the queue comes back from the label; a `done` from before is not trusted.
  const { hc, sessions } = await setup(t, { state: 'done', labels: { [QUEUE]: '["沉淀一下","再跑一遍测试"]' } });
  assert.deepEqual(sessions.get('t1').queue, ['沉淀一下', '再跑一遍测试']);
  assert.deepEqual(hc.sent, []);
  hc.status('idle');
  await tick();
  assert.deepEqual(hc.sent, ['沉淀一下']);
  // The core goes away mid-turn and comes back showing `done`: wait for idle again.
  hc.status('working');
  await tick();
  hc.sub.emit('disconnected');
  hc.term.status = { app: 'claude-code', state: 'done' };
  hc.sub.emit('connected');
  hc.snapshot();
  await tick();
  assert.deepEqual(hc.sent, ['沉淀一下']);
  // A recovered terminal: the shell comes back first, then the resumed agent reports idle.
  hc.term.foreground = zshFg;
  hc.term.status = null;
  hc.snapshot();
  await tick();
  assert.deepEqual(hc.sent, ['沉淀一下']);
  hc.foreground(claudeFg);
  hc.status('idle');
  await tick();
  assert.deepEqual(hc.sent, ['沉淀一下', '再跑一遍测试']);
});
