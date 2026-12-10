import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chatItems, fold, page, steps, ChatFeed } from '../server/chat.js';

const line = (o) => JSON.stringify(o);
const claude = {
  you: line({ type: 'user', message: { role: 'user', content: '把日报改一下' } }),
  result: line({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'x', content: 'ok' }] } }),
  said: line({ type: 'assistant', message: { content: [{ type: 'thinking', thinking: '…' }, { type: 'text', text: '好，**先**看看。' }] } }),
  bash: line({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'npm test\n# again' } }] } }),
  mcp: line({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'mcp__iphone_use__pua_tap', input: { x: 1 } }] } }),
  sub: line({ type: 'assistant', isSidechain: true, message: { content: [{ type: 'text', text: 'subagent' }] } }),
  compact: line({ type: 'user', isCompactSummary: true, message: { content: 'This session is being continued…' } }),
  command: line({ type: 'user', message: { content: '<command-name>/clear</command-name>' } }),
};

test('A Claude transcript reads as what you said, what it answered and the tools it used', () => {
  const items = Object.values(claude).flatMap((l) => chatItems(l, 'claude'));
  assert.deepEqual(items, [
    { k: 'you', text: '把日报改一下' },
    { k: 'ai', text: '好，**先**看看。' },
    { k: 'tool', name: 'Bash', what: 'npm test' },
    { k: 'tool', name: 'pua_tap', what: '' },
    { k: 'note', text: '之前的对话已压缩' },
  ]);
});

test("Claude's question to you reads as its options", () => {
  const ask = line({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'AskUserQuestion', input: { questions: [{ question: '用哪个？', options: [{ label: 'A' }, { label: 'B' }] }] } }] } });
  assert.deepEqual(chatItems(ask, 'claude'), [{ k: 'ai', text: '用哪个？\n- A\n- B' }]);
});

test('A Codex rollout reads the same way', () => {
  const r = (payload) => line({ type: 'response_item', payload });
  const items = [
    r({ type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>…' }] }),
    r({ type: 'message', role: 'user', content: [{ type: 'input_text', text: '跑测试' }] }),
    r({ type: 'function_call', name: 'shell', arguments: JSON.stringify({ command: ['bash', '-lc', 'npm test'] }) }),
    r({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '都过了。' }] }),
    line({ type: 'event_msg', payload: { type: 'agent_message', message: '都过了。' } }),
  ].flatMap((l) => chatItems(l, 'codex'));
  assert.deepEqual(items, [
    { k: 'you', text: '跑测试' },
    { k: 'tool', name: 'shell', what: 'npm test' },
    { k: 'ai', text: '都过了。' },
  ]);
});

const prompt = (text) => line({ type: 'user', message: { role: 'user', content: text } });
const said = (text) => line({ type: 'assistant', message: { content: [{ type: 'text', text }] } });
const ran = (command) => line({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command } }] } });
// What makes a long session big: tool results, here 300 KB each.
const result = () => line({ parentUuid: 'p', type: 'user', message: { role: 'user', content: [{ tool_use_id: 't', type: 'tool_result', content: 'x'.repeat(300 * 1024) }] } });

test('A session reads as turns: what you asked, the answer it ended on, and how many steps took it there', () => {
  const es = [prompt('跑测试'), said('我先跑一下'), ran('npm test'), result(), ran('npm test'), said('都过了'), claude.compact, said('接着说')]
    .map((l, i) => ({ at: i * 10, end: i * 10 + 10, items: chatItems(l, 'claude') }))
    .filter((e) => e.items.length);
  assert.deepEqual(fold(es), [
    { at: 0, end: 60, you: '跑测试', answer: '都过了', steps: 3, tools: { Bash: 2 } },
    { at: 60, end: 70, note: '之前的对话已压缩' },
    { at: 70, end: 80, you: null, answer: '接着说', steps: 0, tools: {} },
  ]);
});

test('Turns come a page at a time from the newest, with none lost or doubled where a chunk cuts one', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jo-chat-'));
  try {
    const file = path.join(dir, 'a.jsonl');
    // 12 turns of 3 big results each: about 900 KB a turn, so every chunk read back starts inside one.
    fs.writeFileSync(file, Array.from({ length: 12 }, (_, i) => [prompt(`问 ${i}`), ran('ls'), result(), result(), result(), said(`答 ${i}`)].join('\n') + '\n').join(''));
    const size = fs.statSync(file).size;
    const one = page(file, 'claude', size, 5);
    assert.deepEqual(one.turns.map((t) => [t.you, t.answer, t.steps]), [7, 8, 9, 10, 11].map((i) => [`问 ${i}`, `答 ${i}`, 1]));
    assert.equal(one.more, true);
    assert.equal(one.stop, size);
    const two = page(file, 'claude', one.first, 5);
    assert.deepEqual(two.turns.map((t) => t.you), ['问 2', '问 3', '问 4', '问 5', '问 6']);
    const three = page(file, 'claude', two.first, 5);
    assert.deepEqual(three.turns.map((t) => t.you), ['问 0', '问 1']);
    assert.equal(three.more, false);
    assert.deepEqual(steps(file, 'claude', one.turns[0].at, one.turns[0].end), [
      { k: 'you', text: '问 7' },
      { k: 'tool', name: 'Bash', what: 'ls' },
      { k: 'ai', text: '答 7' },
    ]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("A phone's open session: the newest turns, then the last one again as it grows, and over on a new transcript", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jo-chat-'));
  try {
    const a = path.join(dir, 'a.jsonl');
    fs.writeFileSync(a, prompt('把日报改一下') + '\n' + said('好') + '\n');
    const ses = { file: a };
    const got = [];
    const feed = new ChatFeed((m) => got.push(m), { chatOf: () => (ses.file === undefined ? null : { agent: 'claude', file: ses.file }) }, 1e9);
    feed.open('t1', 10);
    assert.deepEqual(got.shift(), { t: 'chat', id: 't1', reset: true, turns: [{ at: 0, end: fs.statSync(a).size, you: '把日报改一下', answer: '好', steps: 0, tools: {} }], more: false, first: 0 });

    // Half a line waits for the rest; then the turn it adds to comes again, whole.
    fs.appendFileSync(a, ran('npm test').slice(0, 20));
    feed.tick();
    assert.deepEqual(got, []);
    fs.appendFileSync(a, ran('npm test').slice(20) + '\n' + result() + '\n' + said('改好了') + '\n' + prompt('再看看') + '\n');
    feed.tick();
    const m = got.shift();
    assert.deepEqual(m.live.map((t) => [t.you, t.answer, t.steps, t.tools]), [['把日报改一下', '改好了', 2, { Bash: 1 }], ['再看看', null, 0, {}]]);

    // Its steps, when opened.
    feed.steps('t1', m.live[0].at, m.live[0].end);
    assert.deepEqual(got.shift().items.map((it) => it.k), ['you', 'ai', 'tool', 'ai']);

    const b = path.join(dir, 'b.jsonl');
    fs.writeFileSync(b, prompt('新的') + '\n');
    ses.file = b;
    feed.tick();
    assert.deepEqual(got.shift().turns.map((t) => t.you), ['新的']);

    ses.file = undefined; // the agent quit: back to the terminal
    feed.tick();
    assert.deepEqual(got.shift(), { t: 'chat', id: 't1', none: true });
    assert.equal(feed.id, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('What the agent writes reaches the phone as it writes it, not at the next look', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jo-chat-'));
  let feed;
  try {
    const a = path.join(dir, 'a.jsonl');
    fs.writeFileSync(a, prompt('跑测试') + '\n');
    const got = [];
    feed = new ChatFeed((m) => got.push(m), { chatOf: () => ({ agent: 'claude', file: a }) }, 1e9);
    feed.open('t1', 10);
    got.length = 0;
    // The watch takes a moment to start (FSEvents); a write in that moment waits for the timer.
    await new Promise((r) => setTimeout(r, 150));
    fs.appendFileSync(a, said('都过了') + '\n');
    for (let i = 0; i < 40 && !got.length; i++) await new Promise((r) => setTimeout(r, 25));
    assert.deepEqual(got.shift()?.live.map((t) => [t.you, t.answer]), [['跑测试', '都过了']]);
    feed.close();
    fs.appendFileSync(a, said('还有') + '\n');
    await new Promise((r) => setTimeout(r, 200));
    assert.deepEqual(got, []);
  } finally {
    feed?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("The phone sets a reply's Markdown, and nothing in it runs as page code", async () => {
  const { md } = await import('../web/chat.js');
  assert.equal(md('<img src=x onerror=alert(1)> **粗** `a<b`'), '<p>&lt;img src=x onerror=alert(1)&gt; <b>粗</b> <code>a&lt;b</code></p>');
  assert.equal(md('[文档](https://x.cn/a?b=1&c=2) [本机](file:///Users/a.md)'), '<p><a href="https://x.cn/a?b=1&amp;c=2" target="_blank" rel="noopener">文档</a> 本机</p>');
  assert.doesNotMatch(md('[坏](javascript:alert(1))'), /<a /);
  assert.equal(md('见 https://x.cn/p。'), '<p>见 <a href="https://x.cn/p" target="_blank" rel="noopener">https://x.cn/p</a>。</p>');
  assert.equal(md('## 结论\n- 一\n  - 二\n\n1. 甲'), '<h4>结论</h4><ul><li>一</li><li class="deep">二</li></ul><ol><li>甲</li></ol>');
  assert.equal(md('| a | b |\n|---|---|\n| 1 | 2 |'), '<div class="tbl"><table><thead><tr><th class="nw">a</th><th class="nw">b</th></tr></thead><tbody><tr><td class="nw">1</td><td class="nw">2</td></tr></tbody></table></div>');
  assert.equal(md('```\n<x>\n```\n> 引用'), '<pre><code>&lt;x&gt;</code></pre><blockquote>引用</blockquote>');
  assert.equal(md('| 不是表格\n下一行'), '<p>| 不是表格<br>下一行</p>');
});
