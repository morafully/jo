// An agent's session as a conversation for the phone (web/chat.js), turn by turn as Persona's app shows it: what you
// asked and the answer it ended on, with the steps between them one line until opened. Read from the agent's own
// transcript (Claude's or Codex's) a page at a time from the newest, and followed while a phone has it open; nothing
// is kept.
import fs from 'node:fs';
import { promptText, lastSaid } from './agents.js';

const one = (t) => Array.from(String(t ?? '').split('\n').map((l) => l.trim()).find(Boolean) || '').slice(0, 160).join('');

// What a Claude tool call is about, in a few words: the command, the file, the pattern, the address.
function toolLine(name = '', i = {}) {
  const what =
    name === 'Bash' ? i.command
    : /^(Read|Edit|Write|MultiEdit)$/.test(name) ? i.file_path
    : name === 'NotebookEdit' ? i.notebook_path
    : /^(Grep|Glob)$/.test(name) ? i.pattern
    : name === 'WebSearch' ? i.query
    : name === 'WebFetch' ? i.url
    : /^(Task|Agent)$/.test(name) ? i.description
    : name === 'Skill' ? i.skill
    : name === 'TodoWrite' ? `${(i.todos || []).length} 项待办`
    : Object.values(i).find((v) => typeof v === 'string');
  return { k: 'tool', name: name.replace(/^mcp__.*__/, ''), what: one(what) };
}

// One transcript line as chat items: none for a tool's result, a thought, a subagent's work or metadata.
export function chatItems(line, agent) {
  let r;
  try {
    r = JSON.parse(line);
  } catch {
    return [];
  }
  if (agent === 'claude') {
    if (r?.isSidechain) return [];
    if (r?.type === 'user') {
      if (r.isCompactSummary) return [{ k: 'note', text: '之前的对话已压缩' }];
      const t = promptText(r, agent);
      return t ? [{ k: 'you', text: t }] : [];
    }
    const c = r?.type === 'assistant' ? r.message?.content : null;
    if (!Array.isArray(c)) return [];
    return c.flatMap((b) => {
      if (b?.type === 'text') return b.text?.trim() ? [{ k: 'ai', text: b.text.trim() }] : [];
      if (b?.type !== 'tool_use') return [];
      // What waits on you reads as what it says.
      if (b.name === 'AskUserQuestion') {
        const qs = (b.input?.questions || []).map((q) => [q.question, ...(q.options || []).map((o) => `- ${o.label}`)].join('\n'));
        return qs.length ? [{ k: 'ai', text: qs.join('\n\n') }] : [];
      }
      if (b.name === 'ExitPlanMode' && b.input?.plan) return [{ k: 'ai', text: b.input.plan }];
      return [toolLine(b.name, b.input)];
    });
  }
  if (agent === 'codex') {
    const p = r?.type === 'response_item' ? r.payload : null;
    if (p?.type === 'message' && p.role === 'user') {
      const t = promptText(r, agent);
      return t ? [{ k: 'you', text: t }] : [];
    }
    if (p?.type === 'message' && p.role === 'assistant') {
      const t = (p.content || []).filter((b) => b?.type === 'output_text').map((b) => b.text).join('\n').trim();
      return t ? [{ k: 'ai', text: t }] : [];
    }
    if (p?.type === 'function_call' || p?.type === 'custom_tool_call') {
      const cmd = lastSaid(r, agent);
      return [{ k: 'tool', name: cmd ? 'shell' : p.name || '', what: cmd ? cmd.replace(/^\$ /, '') : '' }];
    }
  }
  return [];
}

// A tool's result, told from the start of its line without parsing it: in a long session these are most of the
// transcript (a 164 MB one held 1 prompt in its last megabyte), some a megabyte each.
function skip(head, agent) {
  if (agent === 'claude') return head.includes('"content":[{"tool_use_id"') || head.includes('"isSidechain":true');
  if (agent === 'codex') return head.includes('"type":"function_call_output"') || head.includes('"type":"custom_tool_call_output"');
  return false;
}

// The whole lines of buf (which starts at byte `base` of the file) from `from`, as {at, end, items}.
function entries(buf, base, from, agent) {
  const out = [];
  for (let i = from, j; (j = buf.indexOf(10, i)) >= 0; i = j + 1) {
    if (j === i || skip(buf.toString('latin1', i, Math.min(j, i + 2000)), agent)) continue;
    const items = chatItems(buf.toString('utf8', i, j), agent);
    if (items.length) out.push({ at: base + i, end: base + j + 1, items });
  }
  return out;
}

function bytes(file, from, to) {
  const buf = Buffer.alloc(Math.max(0, to - from));
  const fd = fs.openSync(file, 'r');
  try {
    fs.readSync(fd, buf, 0, buf.length, from);
  } finally {
    fs.closeSync(fd);
  }
  return buf;
}

// Entries into turns: a prompt starts one; a compaction is a note of its own. `t`, the turn the entries go on from,
// is listed first when they add to it. A turn: {at, end, you, answer, steps, tools: {name: count}}, its answer the
// last thing it said and its steps the tools and the words before that.
export function fold(es, t = null) {
  const out = [];
  for (const e of es) {
    for (const it of e.items) {
      if (it.k === 'note') {
        out.push({ at: e.at, end: e.end, note: it.text });
        t = null;
        continue;
      }
      if (it.k === 'you' || !t) out.push((t = { at: e.at, end: e.end, you: it.k === 'you' ? it.text : null, answer: null, steps: 0, tools: {} }));
      else if (out.at(-1) !== t) out.push(t);
      if (it.k === 'ai') {
        if (t.answer !== null) t.steps++;
        t.answer = it.text;
      } else if (it.k === 'tool') {
        t.steps++;
        t.tools[it.name] = (t.tools[it.name] || 0) + 1;
      }
      t.end = e.end;
    }
  }
  return out;
}

// The `n` turns before byte `upto`, read back a chunk at a time until they are there. A turn the chunk cut into is
// left for the next page; at the file's start it is whole. `stop` is where the last whole line read ends.
export function page(file, agent, upto, n) {
  for (let size = 512 * 1024; ; size *= 4) {
    const start = Math.max(0, upto - size);
    const buf = bytes(file, start, upto);
    let ts = fold(entries(buf, start, start ? buf.indexOf(10) + 1 : 0, agent));
    if (start && ts[0] && ts[0].you === null && !ts[0].note) ts = ts.slice(1);
    if (ts.length >= n || !start || size >= 64 * 1024 * 1024) {
      const turns = ts.slice(-n);
      return { turns, more: ts.length > n || start > 0, first: turns[0]?.at ?? upto, stop: start + buf.lastIndexOf(10) + 1 };
    }
  }
}

// One turn's steps in full, for when a phone opens them.
export function steps(file, agent, at, end) {
  return entries(bytes(file, at, Math.min(end, at + 32 * 1024 * 1024)), at, 0, agent).flatMap((e) => e.items);
}

// What one phone has open, over its state socket: the newest turns ({t: 'chat', reset}), older pages as it scrolls up
// ({page}), a turn's steps when it opens them ({t: 'chat-steps'}), and the newest turn again as the transcript grows
// ({live}). {none} when the session has no agent to follow. A new transcript (/clear, a resumed one) starts over.
// The transcript is watched, so a step shows on the phone as the agent writes it; the timer is there for what a watch
// misses (a file replaced, a watch that failed).
export class ChatFeed {
  constructor(send, sessions, every = 700) {
    Object.assign(this, { send, sessions, every, id: null, timer: null, watcher: null, watched: null, soon: null });
  }

  open(id, n) {
    this.close();
    Object.assign(this, { id, n: clamp(n), file: undefined, at: 0, last: null });
    this.tick();
    this.timer = setInterval(() => this.tick(), this.every);
  }

  close() {
    clearInterval(this.timer);
    clearTimeout(this.soon);
    this.watcher?.close();
    this.id = this.timer = this.soon = this.watcher = this.watched = null;
  }

  // Writes come in bursts (a line, then the next): one read a moment after the first.
  follow(file) {
    if (file === this.watched) return;
    this.watcher?.close();
    this.watcher = null;
    this.watched = file;
    if (!file) return;
    try {
      this.watcher = fs.watch(file, () => (this.soon ??= setTimeout(() => ((this.soon = null), this.id && this.tick()), 15)));
      this.watcher.on('error', () => {});
    } catch {}
  }

  older(id, before, n) {
    if (id !== this.id || !this.file || !Number.isSafeInteger(before) || before < 0 || before > this.at) return;
    const p = page(this.file, this.agent, before, clamp(n));
    this.send({ t: 'chat', id, page: true, turns: p.turns, more: p.more, first: p.first });
  }

  steps(id, at, end) {
    if (id !== this.id || !this.file || !Number.isSafeInteger(at) || !Number.isSafeInteger(end) || at < 0 || end > this.at || end <= at) return;
    this.send({ t: 'chat-steps', id, at, items: steps(this.file, this.agent, at, end) });
  }

  tick() {
    const { id } = this;
    const c = this.sessions.chatOf(id);
    if (!c) {
      this.send({ t: 'chat', id, none: true });
      return this.close();
    }
    this.follow(c.file);
    let size = null;
    try {
      size = c.file ? fs.statSync(c.file).size : null;
    } catch {}
    if (c.file !== this.file || (size !== null && size < this.at)) {
      Object.assign(this, { file: c.file, agent: c.agent, at: 0, last: null });
      const p = size ? page(c.file, c.agent, size, this.n) : { turns: [], more: false, first: 0, stop: 0 };
      this.at = p.stop;
      this.last = p.turns.at(-1)?.note ? null : p.turns.at(-1) || null;
      return this.send({ t: 'chat', id, reset: true, turns: p.turns, more: p.more, first: p.first });
    }
    if (size === null || size <= this.at) return;
    const buf = bytes(this.file, this.at, size);
    const stop = buf.lastIndexOf(10) + 1;
    if (!stop) return;
    const changed = fold(entries(buf.subarray(0, stop), this.at, 0, this.agent), this.last);
    this.at += stop;
    if (!changed.length) return;
    this.last = changed.at(-1).note ? null : changed.at(-1);
    this.send({ t: 'chat', id, live: changed });
  }
}

const clamp = (n) => Math.max(1, Math.min(50, Number.isSafeInteger(n) ? n : 10));
