// 最近关闭的会话…: the sessions closed in Jo, and on a search Claude's and Codex's other conversations too.
// What Jo keeps of a closed one is its agent, conversation id, kept flags, folder and closing time, in the
// core's `jo.closed` document (so it outlives restarts of Jo and of the core). No title and no output: a
// title is read from the agent's own transcript when the list is shown, and stays in memory. The page
// gets a one-time key per row, never the conversation id.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { readTail, groupName, projectRoot } from './sessions.js';

export const DOC = 'jo.closed';
const DAY = 86400000;
const KEEP_DAYS = 30;
const KEEP = 200;
const LABEL = { claude: 'Claude', codex: 'Codex', agy: 'agy', trae: 'TRAE', traex: 'TRAE', doubao: '豆包' };
const home = os.homedir();
const codexHome = () => process.env.CODEX_HOME || path.join(home, '.codex');

// The newest first, one row per conversation, nothing older than KEEP_DAYS, at most KEEP.
export function addClosed(list, entry, now = Date.now()) {
  const same = (e) => entry.sid && e.agent === entry.agent && e.sid === entry.sid;
  return [entry, ...list.filter((e) => !same(e) && now - e.at < KEEP_DAYS * DAY)].slice(0, KEEP);
}

const firstLine = (s) => String(s || '').trim().split('\n')[0].slice(0, 200);

// Claude appends its titles as it goes: a name you gave (custom-title), its own (ai-title), your last prompt.
export function claudeTitle(text) {
  let custom = '';
  let ai = '';
  let prompt = '';
  for (const line of text.split('\n')) {
    if (!/"type":"(custom-title|ai-title|last-prompt)"/.test(line)) continue;
    try {
      const o = JSON.parse(line);
      custom = o.customTitle || custom;
      ai = o.aiTitle || ai;
      prompt = o.lastPrompt || prompt;
    } catch {}
  }
  return firstLine(custom || ai || prompt);
}

// Where a Claude conversation ran, and whether you typed into it (`cli`) or a program ran it (`claude -p`).
export function claudeHead(text) {
  for (const line of text.split('\n')) {
    if (!line.includes('"cwd"')) continue;
    try {
      const o = JSON.parse(line);
      if (o.cwd) return { cwd: o.cwd, typed: o.entrypoint === 'cli' };
    } catch {}
  }
  return null;
}

// A Codex rollout starts with its session_meta; codex-tui is the one you type into (not exec, not the desktop app).
export function codexHead(text) {
  let meta = null;
  let prompt = '';
  for (const line of text.split('\n')) {
    if (!meta && line.includes('"session_meta"')) {
      try {
        meta = JSON.parse(line).payload;
      } catch {}
    } else if (!prompt && line.includes('"user_message"')) {
      try {
        const o = JSON.parse(line);
        if (o.payload?.type === 'user_message') prompt = firstLine(o.payload.message);
      } catch {}
    }
    if (meta && prompt) break;
  }
  return meta?.id ? { sid: meta.id, cwd: meta.cwd, typed: meta.originator === 'codex-tui', prompt } : null;
}

// Codex's own thread names, the last one per id.
export function codexNames(text) {
  const names = new Map();
  for (const line of text.split('\n')) {
    try {
      const o = JSON.parse(line);
      if (o.id && o.thread_name) names.set(o.id, o.thread_name);
    } catch {}
  }
  return names;
}

const readHead = (file, bytes) => {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(bytes);
    return buf.subarray(0, fs.readSync(fd, buf, 0, bytes, 0)).toString('utf8');
  } catch {
    return '';
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
};

// The folder to show a conversation in and reopen it in: its real path when it exists (a project renamed
// and still linked from its old name shows the new one); for a Claude conversation whose folder is gone,
// the existing folder Claude files it under now (its project folder is the path with every character
// but letters and digits turned into "-"), so a conversation of a renamed project still opens.
export function folderOf(cwd, transcript, candidates) {
  try {
    if (cwd) return fs.realpathSync(cwd);
  } catch {}
  if (!transcript) return null;
  const want = path.basename(path.dirname(transcript));
  return candidates().find((d) => d.replace(/[^A-Za-z0-9]/g, '-') === want) || null;
}

const tilde = (p) => (p === home || p?.startsWith(home + '/') ? '~' + p.slice(home.length) : p || '');
const matches = (row, words) => {
  const hay = [row.title, tilde(row.cwd), groupName(projectRoot(row.cwd)), LABEL[row.agent] || 'shell'].join(' ').toLowerCase();
  return words.every((w) => hay.includes(w));
};

export class History {
  constructor({ hc, sessions, config, log = () => {} }) {
    this.hc = hc;
    this.sessions = sessions;
    this.claudeDirs = config.claudeDirs || [];
    this.projectsDir = config.projectsDir;
    this.log = log;
    this.keys = new Map(); // one-time key → { agent, sid, flags, cwd, at }
    this.files = new Map(); // transcript → { mtime, size, row }, so a search reads only what changed
    this.names = { mtime: 0, map: new Map() };
  }

  async read() {
    const r = await this.hc.call('doc.get', { name: DOC });
    return { list: Array.isArray(r.value) ? r.value : [], version: r.version };
  }

  // Changes the list as `change` says, again on a conflict with another writer. One change at a time, in
  // the order asked, so a quick ⇧⌘T's forget never lands before the close's record.
  update(change) {
    const run = async () => {
      for (let i = 0; i < 3; i++) {
        const { list, version } = await this.read();
        try {
          await this.hc.call('doc.set', { name: DOC, value: change(list), version });
          return;
        } catch (e) {
          if (e.kind !== 'conflict') throw e;
        }
      }
    };
    this.chain = (this.chain || Promise.resolve()).then(run, run);
    return this.chain;
  }

  record({ agent, sid, flags, cwd, at }) {
    return this.update((list) => addClosed(list, { agent, sid, flags, cwd, at }));
  }

  forget(e) {
    return this.update((list) => list.filter((x) => !(x.at === e.at && x.cwd === e.cwd && x.sid === e.sid)));
  }

  // The rows for a query: the closed ones (all of them when the query is empty), then other conversations.
  async list(q = '') {
    const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
    const open = new Set(this.sessions.list().map((s) => this.sessions.sessionId(s.id)).filter(Boolean));
    const seen = new Set();
    const rows = [];
    let folders = null;
    const candidates = () => (folders ||= this.folders());
    for (const e of (await this.read()).list) {
      if (e.sid && (open.has(e.sid) || seen.has(e.sid))) continue;
      if (e.sid) seen.add(e.sid);
      const cwd = folderOf(e.cwd, e.agent === 'claude' && this.sessions.claudeTranscript(e.sid), candidates);
      if (!cwd) continue;
      const row = { ...e, cwd, was: e.cwd, kind: 'closed', title: this.titleOf(e) };
      if (matches(row, words)) rows.push(row);
    }
    if (words.length) {
      const others = this.others(candidates).filter((r) => !open.has(r.sid) && !seen.has(r.sid) && matches(r, words));
      rows.push(...others.slice(0, 50));
    }
    if (this.keys.size > 2000) this.keys.clear();
    // `at` and `was` stay as recorded, so taking a row back finds it in the document.
    return rows.map(({ agent, sid, flags = [], cwd, was, at, kind, title }) => {
      const key = crypto.randomBytes(9).toString('base64url');
      this.keys.set(key, { agent, sid, flags, cwd, was, at, kind });
      return { key, kind, agent, title, cwd, group: groupName(projectRoot(cwd)), at };
    });
  }

  // Folders a renamed project's conversation may belong to now: the projects folder's, the open sessions', home.
  folders() {
    const out = new Set([home]);
    try {
      for (const e of fs.readdirSync(this.projectsDir, { withFileTypes: true })) if (e.isDirectory()) out.add(path.join(this.projectsDir, e.name));
    } catch {}
    for (const s of this.sessions.list()) if (s.root) out.add(s.root);
    return [...out];
  }

  // The row a key stands for, taken off the closed list as it opens again.
  async take(key) {
    const e = this.keys.get(key);
    if (!e) return null;
    this.keys.delete(key);
    if (e.kind === 'closed') await this.forget({ ...e, cwd: e.was }).catch((err) => this.log(`history: ${err.message}`));
    return e;
  }

  titleOf(e) {
    if (e.agent === 'claude') {
      const f = this.sessions.claudeTranscript(e.sid);
      return f ? this.claudeRow(f)?.title || '' : '';
    }
    if (e.agent === 'codex') {
      const f = this.sessions.codexTranscript(e.sid);
      return this.codexName(e.sid) || (f ? this.codexRow(f)?.title || '' : '');
    }
    return '';
  }

  cached(file, read) {
    let st;
    try {
      st = fs.statSync(file);
    } catch {
      return null;
    }
    const hit = this.files.get(file);
    if (hit && hit.mtime === st.mtimeMs && hit.size === st.size) return hit.row;
    const row = read(st);
    this.files.set(file, { mtime: st.mtimeMs, size: st.size, row });
    return row;
  }

  claudeRow(file) {
    return this.cached(file, (st) => {
      const head = claudeHead(readHead(file, 64 * 1024));
      if (!head) return null;
      let title = claudeTitle(readTail(file, 128 * 1024));
      if (!title && st.size > 128 * 1024) title = claudeTitle(readTail(file, 2 * 1024 * 1024));
      return { agent: 'claude', sid: path.basename(file, '.jsonl'), file, cwd: head.cwd, typed: head.typed, title, at: st.mtimeMs };
    });
  }

  codexRow(file) {
    return this.cached(file, (st) => {
      const head = codexHead(readHead(file, 256 * 1024));
      return head && { agent: 'codex', sid: head.sid, cwd: head.cwd, typed: head.typed, title: head.prompt, at: st.mtimeMs };
    });
  }

  codexName(sid) {
    const f = path.join(codexHome(), 'session_index.jsonl');
    try {
      const m = fs.statSync(f).mtimeMs;
      if (m !== this.names.mtime) this.names = { mtime: m, map: codexNames(fs.readFileSync(f, 'utf8')) };
    } catch {}
    return this.names.map.get(sid) || '';
  }

  // Conversations you typed into in the last KEEP_DAYS, newest first, in folders that still exist.
  others(candidates = () => [], now = Date.now()) {
    const since = now - KEEP_DAYS * DAY;
    const rows = [];
    const dirs = (d) => {
      try {
        return fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(d, e.name));
      } catch {
        return [];
      }
    };
    const recent = (d) => {
      try {
        return fs
          .readdirSync(d)
          .filter((n) => n.endsWith('.jsonl'))
          .map((n) => path.join(d, n))
          .filter((f) => fs.statSync(f).mtimeMs >= since);
      } catch {
        return [];
      }
    };
    for (const root of this.claudeDirs) for (const d of dirs(path.join(root, 'projects'))) for (const f of recent(d)) rows.push(this.claudeRow(f));
    // Codex files by day: <sessions>/<year>/<month>/<day>/rollout-…-<id>.jsonl.
    const day = (p) => Date.parse(p.split(path.sep).slice(-3).join('-'));
    const days = dirs(path.join(codexHome(), 'sessions')).flatMap(dirs).flatMap(dirs).filter((d) => day(d) >= since - DAY);
    for (const d of days) for (const f of recent(d)) rows.push(this.codexRow(f));
    const seen = new Set();
    return rows
      .filter((r) => r && r.typed && !seen.has(r.sid) && seen.add(r.sid))
      .map((r) => ({ ...r, cwd: folderOf(r.cwd, r.agent === 'claude' && r.file, candidates) }))
      .filter((r) => r.cwd)
      .map((r) => ({ ...r, kind: 'other', title: r.agent === 'codex' ? this.codexName(r.sid) || r.title : r.title }))
      .sort((a, b) => b.at - a.at);
  }
}
