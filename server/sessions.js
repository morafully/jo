// The session list: herdr-core's terminals plus what Jo keeps about them in `jo.*` labels.
// Labels live in the core, so every client (desktop, phone, Persona) sees the same titles, groups
// and read marks, and they survive restarts of Jo and of the core.
import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import {
  AGENTS,
  agentOf,
  cleanTitle,
  stateOf,
  titleSpins,
  codexThreadId,
  resumeLine,
  encodeResume,
  decodeResume,
  keptFlags,
  dialogOf,
  isShell,
  decodeHook,
  hookState,
  REASONS,
  lastPrompt,
  cardLine,
  forkLine,
} from './agents.js';
import { askOf, askKey } from '../web/ask.js';

export const L = {
  mine: 'jo',
  title: 'jo.title', // a name the user gave; wins over everything
  last: 'jo.last', // the last agent title, kept after the agent exits
  dir: 'jo.dir', // the folder the agent ran in, for grouping
  seen: 'jo.seen', // ms when someone last looked
  resume: 'jo.resume', // <agent>:<id>:<root pid>
  resumed: 'jo.resumed', // root pid a resume was already typed into
  hook: 'jo.hook', // what the agent's hooks reported (server/hooks.js), JSON
  order: 'jo.order', // sort key inside the group, set by a move or a fork; else -created
  unread: 'jo.unread', // "1": marked unread by hand, until someone looks
  prefix: 'jo.prefix', // Otty's tab prefix, shown as "<prefix>: <title>"
  mark: 'jo.mark', // a mark set by hand, "processing" or "failed", until cleared or the agent's state changes after it
  marked: 'jo.marked', // ms when that mark was set
  cleared: 'jo.cleared', // ms when 清除徽章 put the agent's own state away, until news after it
};

const MARKS = new Set(['processing', 'failed']);

const ATTENTION = new Set(['done', 'blocked', 'error']);
const home = os.homedir();

export function tildify(p) {
  if (!p) return '';
  return p === home ? '~' : p.startsWith(home + '/') ? '~' + p.slice(home.length) : p;
}

const rootCache = new Map();
export function projectRoot(dir) {
  if (!dir) return '';
  if (rootCache.has(dir)) return rootCache.get(dir);
  let d = dir;
  let root = dir;
  while (d && d !== path.dirname(d)) {
    if (d === home) break;
    if (fs.existsSync(path.join(d, '.git'))) {
      root = d;
      break;
    }
    d = path.dirname(d);
  }
  rootCache.set(dir, root);
  return root;
}

// Otty names a group after the folder with its first letter raised: side_project_notes → Side_project_notes.
// Folders under a hidden one keep their name (~/.config/claude stays "claude"), so a group never reads
// like the Claude tag on its rows.
export function groupName(root) {
  if (!root || root === home) return '~';
  const b = path.basename(root);
  if (root.split('/').some((p) => p.startsWith('.'))) return b;
  return b.charAt(0).toUpperCase() + b.slice(1);
}

// A live agent's hook record; null once the program it speaks for has gone.
export function liveHook(term, agent = agentOf(term)) {
  const h = agent ? decodeHook(term.labels?.[L.hook]) : null;
  return h && h.agent === agent && h.pid === term.foreground?.pid ? h : null;
}

// Where Codex keeps its conversations.
const codexSessions = () => path.join(process.env.CODEX_HOME || path.join(home, '.codex'), 'sessions');

// The conversation a row stands for: the running agent's (its hook, else this shell's resume record),
// or the one a recovered terminal can reopen.
export function sessionIdOf(term, agent = agentOf(term), hook = liveHook(term, agent)) {
  const r = decodeResume(term.labels?.[L.resume]);
  if (agent) return hook?.sid || (r && r.agent === agent && r.pid === term.pid ? r.id : null) || null;
  return r && r.pid !== term.pid ? r.id : null;
}

export function readTail(file, bytes) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const n = Math.min(size, bytes);
    const buf = Buffer.alloc(n);
    fs.readSync(fd, buf, 0, n, size - n);
    return buf.toString('utf8');
  } catch {
    return '';
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function number(s) {
  const n = s == null || s === '' ? NaN : Number(s);
  return Number.isFinite(n) ? n : null;
}

// One row of the sidebar, derived from a terminal record and Jo's side facts.
export function view(term, side = {}) {
  const labels = term.labels || {};
  const agent = agentOf(term);
  const live = term.state === 'live';
  // The agent's hooks first when they are installed and up to date; the terminal's own facts otherwise.
  const hook = live ? liveHook(term, agent) : null;
  const hooked = hookState(term, hook, side.local);
  const state = live ? hooked || stateOf(term, agent, side.local) : null;
  const machine = term.address.includes('/') ? term.address.split('/')[0] : null;
  const dir = labels[L.dir] || term.foreground?.cwd || term.cwd;
  const root = projectRoot(dir);
  const clean = agent ? cleanTitle(term.title, agent) : '';
  const fg = term.foreground;
  const shellTitle = fg && !isShell(fg) ? path.basename(fg.argv?.[0] || fg.name || '') : tildify(fg?.cwd || term.cwd);
  // A running agent names the row itself; after it exits, its last name stays until a new one comes.
  const bare = labels[L.title] || (agent ? side.claudeName || clean || '新会话' : labels[L.last] || shellTitle);
  const prefix = labels[L.prefix] || '';
  const attentionAt = side.attentionAt || 0;
  const seen = Math.max(Number(labels[L.seen]) || 0, side.seenAt || 0);
  // 清除徽章 puts the agent's own state away until news after it: a hook, the program's word, or a change of
  // state Jo saw (track keeps stateAt).
  const clearedAt = number(labels[L.cleared]);
  const newsAt = Math.max(hooked ? hook.at : 0, term.status?.state === state ? term.status_ms || 0 : 0, side.stateAt || 0);
  // A hand mark gives way to a change of the agent's state after it: one Jo saw, or a turn's end, question or
  // failure with its own time. Another tool call in the same state is no change; a mark with no time is older.
  const markShown = MARKS.has(labels[L.mark]) && Math.max(side.stateAt || 0, attentionAt) <= (number(labels[L.marked]) ?? 0);
  const resume = decodeResume(labels[L.resume]);
  // Lines waiting for the agent's turn to end (server/queue.js): a JSON array of strings in `jo.queue`.
  let queue = [];
  try {
    const q = JSON.parse(labels['jo.queue'] || '[]');
    if (Array.isArray(q)) queue = q.filter((x) => typeof x === 'string');
  } catch {}
  // Once the program reports, only its own reason counts; the screen's is for those that do not. A hook
  // also knows why a turn failed and that tasks still run in the background.
  let msg = state === 'blocked' || state === 'error' ? (term.status ? (term.status.state === state && term.status.msg) || '' : side.local?.blocked || '') : '';
  if (hooked === 'error') msg = REASONS[hook.why] || hook.why;
  else if (hooked === 'blocked' && !msg) msg = REASONS[hook.why] || '';
  else if (hooked === 'working' && hook.bg) msg = `后台还有 ${hook.bg} 个任务在跑`;
  return {
    id: term.address,
    name: term.name || null,
    machine,
    group: (machine ? machine + ' · ' : '') + groupName(root),
    root,
    dir,
    // Where the shell is now: ⌘T opens here, while dir keeps the folder an agent ran in for the grouping.
    cwd: term.foreground?.cwd || term.cwd,
    title: prefix ? `${prefix}: ${bare}` : bare,
    bare, // the title without its prefix, for renaming
    prefix,
    manual: Boolean(labels[L.title]),
    agent,
    agentLabel: agent ? AGENTS[agent].label : null,
    state,
    msg,
    // What it is doing: the tool running now, todo progress, the first line of your last prompt (read
    // from the agent's transcript into memory, never stored).
    tool: hooked === 'working' ? hook.tool || '' : '',
    todo: hook?.todo ? { done: hook.todo[0], total: hook.todo[1] } : null,
    bg: hooked === 'working' && hook.bg ? hook.bg : 0,
    prompt: agent ? side.prompt || '' : '',
    // Whether a conversation id is known; the id itself only on request (/api/session-id), so it never
    // travels with the prompt.
    hasSession: Boolean(live && sessionIdOf(term, agent, hook)),
    unread: Boolean(state && ATTENTION.has(state) && attentionAt > seen) || labels[L.unread] === '1',
    mark: markShown ? labels[L.mark] : null,
    cleared: Boolean(state) && clearedAt !== null && newsAt <= clearedAt,
    order: number(labels[L.order]),
    attentionAt,
    live,
    busy: Boolean(fg && !isShell(fg)),
    // Lost and waiting for its new shell, or back with a resumable conversation not yet reopened.
    recovering: live && !term.pid,
    resumable: live && !agent && resume && resume.pid !== term.pid ? resume.agent : null,
    created: term.created_ms,
    parent: term.parent || null,
    mine: labels[L.mine] === '1',
    queue,
  };
}

const keyOf = (r) => r.order ?? -r.created;
// A helper (`hc run` child) stays under the session that started it, when both are in one group.
const peerParent = (r, byId) => (r.parent && byId.get(r.parent)?.group === r.group ? r.parent : null);

// Display order; the client groups rows as they come. Groups go as `groups` (the `jo.groups` document) lists them,
// those it does not name after, by their oldest session, so a new session never moves its group. Inside one,
// rows go by `jo.order`, else -created, so a new session comes first.
export function ordered(rows, groups = []) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const oldest = new Map();
  for (const r of rows) oldest.set(r.group, Math.min(oldest.get(r.group) ?? Infinity, r.created || 0));
  const place = new Map();
  groups.forEach((g, i) => place.has(g) || place.set(g, i));
  const rank = (g) => place.get(g) ?? groups.length;
  const kids = new Map();
  const tops = [];
  for (const r of rows) {
    const p = peerParent(r, byId);
    if (p) kids.set(p, [...(kids.get(p) || []), r]);
    else tops.push(r);
  }
  const cmp = (a, b) => keyOf(a) - keyOf(b) || a.created - b.created;
  tops.sort((a, b) => rank(a.group) - rank(b.group) || oldest.get(a.group) - oldest.get(b.group) || (a.group < b.group ? -1 : a.group > b.group ? 1 : 0) || cmp(a, b));
  const out = [];
  const done = new Set();
  const walk = (r) => {
    if (done.has(r.id)) return;
    done.add(r.id);
    out.push(r);
    for (const k of (kids.get(r.id) || []).sort(cmp)) walk(k);
  };
  tops.forEach(walk);
  rows.forEach(walk);
  return out;
}

// A key between two neighbours' (either may be missing), or null when no double fits between them.
export function between(a, b) {
  if (a == null && b == null) return 0;
  if (a == null) return b - 1;
  if (b == null) return a + 1;
  const m = (a + b) / 2;
  return m > a && m < b ? m : null;
}

// Dividers belong to a project's group, not to a row, as Otty's: each has a key among its group's top rows'
// keys, so rows move and close around it. The core's `jo.dividers` document holds [{id, group, key, text}].
export const DIVIDERS = 'jo.dividers';

// A group's top rows and dividers in display order, as {id, key, divider, text}.
export function lineup(rows, dividers, group) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const items = rows.filter((r) => r.group === group && !peerParent(r, byId)).map((r) => ({ id: r.id, key: keyOf(r) }));
  for (const d of dividers) if (d.group === group) items.push({ id: d.id, key: d.key, divider: true, text: d.text });
  return items.sort((a, b) => a.key - b.key);
}

// Where each divider shows: above the first top row of its group with a larger key, or under the group's
// last row (before: null). A group with no rows left keeps its dividers for when it has one again.
export function placeDividers(rows, dividers) {
  const out = [];
  for (const group of new Set(rows.map((r) => r.group))) {
    const items = lineup(rows, dividers, group);
    items.forEach((d, i) => {
      if (d.divider) out.push({ id: d.id, group, text: d.text, before: items.slice(i + 1).find((x) => !x.divider)?.id ?? null });
    });
  }
  return out;
}

const dividerOk = (d) => d && typeof d.id === 'string' && typeof d.group === 'string' && Number.isFinite(d.key) && typeof d.text === 'string';

// The projects' groups in the order they were dragged into: the core's `jo.groups` document, a list of names. A
// group with no rows left keeps its place for when it has one again.
export const GROUPS = 'jo.groups';

// What a project's group shows in place of its folder's name, renamed on its heading: the core's `jo.names`
// document, [{group, name}]. The group keeps its own name for its order and dividers.
export const NAMES = 'jo.names';

// Jo's documents in the core: the field each is read into, what an entry must look like, and its name in a
// message.
const DOCS = {
  [DIVIDERS]: { field: 'dividers', ok: dividerOk, what: '分隔符' },
  [GROUPS]: { field: 'groups', ok: (g) => typeof g === 'string', what: '项目顺序' },
  [NAMES]: { field: 'names', ok: (n) => n && typeof n.group === 'string' && typeof n.name === 'string', what: '项目名' },
};

export function applyEvent(map, ev) {
  const { type, terminal: id, data } = ev;
  if (type === 'doc' || !id) return;
  const t = map.get(id);
  switch (type) {
    case 'created':
    case 'restarted':
      map.set(id, data);
      return;
    case 'removed':
      map.delete(id);
      return;
  }
  if (type === 'labels' && data.record) map.set(id, { ...data.record, labels: data.labels });
  if (!t) return;
  switch (type) {
    case 'lost':
      Object.assign(t, { reason: data.reason, exit_code: data.exit_code, signal: data.signal, pid: null, foreground: null });
      break;
    case 'finished':
      Object.assign(t, data, { state: 'finished', foreground: null });
      break;
    case 'keep':
      t.keep = data.keep;
      break;
    case 'status':
      t.status = data.status;
      t.records = data.records;
      t.reported = data.reported;
      t.status_ms = Date.now();
      break;
    case 'turn':
      t.turn = data.turn;
      break;
    case 'title':
      t.title = data.title;
      break;
    case 'labels':
      t.labels = data.labels;
      break;
    case 'size':
      t.cols = data.cols;
      t.rows = data.rows;
      break;
    case 'foreground':
      t.foreground = data;
      break;
  }
}

export class Sessions extends EventEmitter {
  constructor({ hc, config, log = () => {} }) {
    super();
    this.hc = hc;
    this.config = config;
    this.log = log;
    this.terms = new Map();
    this.side = new Map(); // id → {local, attentionAt, seenAt, stateAt, claudeName, lastState}
    this.viewers = new Map(); // client → {id, active, at}
    this.labelTimers = new Map();
    this.dividers = []; // the `jo.dividers` document
    this.groups = []; // the `jo.groups` document
    this.names = []; // the `jo.names` document
    this.versions = {}; // document name → the version read or written last
    this.chains = {}; // document name → its changes, one at a time
    this.connected = false;
    this.claudeDirs = config.claudeDirs;
  }

  start() {
    this.poll = setInterval(() => this.pollScreens(), 2500);
    this.sub = this.hc.subscribe({});
    this.sub.on('snapshot', (terms) => {
      this.terms = new Map(terms.map((t) => [t.address, t]));
      for (const t of terms) {
        if (t.status && ATTENTION.has(t.status.state) && t.status_ms) this.sideOf(t.address).attentionAt = t.status_ms;
        // A hook record carries its own time, so what was unread before Jo restarted still is.
        const h = liveHook(t);
        if (h && ATTENTION.has(h.state)) this.sideOf(t.address).attentionAt = h.at;
        this.track(t, null);
      }
      this.changed();
      for (const name of Object.keys(DOCS)) this.loadDoc(name);
    });
    this.sub.on('event', (ev) => {
      if (ev.type === 'doc') {
        const name = ev.data?.name;
        if (DOCS[name] && ev.data.version !== this.versions[name]) this.loadDoc(name);
        return;
      }
      const before = this.terms.get(ev.terminal);
      const prevState = before ? view(before, this.sideOf(ev.terminal)).state : null;
      applyEvent(this.terms, ev);
      const t = this.terms.get(ev.terminal);
      if (t) this.track(t, ev, prevState);
      else this.side.delete(ev.terminal);
      if (ev.type !== 'size') this.changed();
    });
    this.sub.on('connected', () => {
      this.connected = true;
      this.emit('core', true);
    });
    this.sub.on('disconnected', () => {
      this.connected = false;
      this.emit('core', false);
    });
  }

  stop() {
    this.sub?.stop();
    clearInterval(this.poll);
  }

  // A terminal the core just started is known here only once its event comes. Waits for it (true), or `ms`
  // (false), so an id handed back works at once: `jo new --after` it, a move, a divider under it. This listener
  // comes after start()'s, so `terms` already has the event in.
  arrived(id, ms = 3000) {
    if (this.terms.has(id)) return Promise.resolve(true);
    return new Promise((resolve) => {
      const done = (ok) => {
        clearTimeout(timer);
        this.sub.off('event', check).off('snapshot', check);
        resolve(ok);
      };
      const check = () => this.terms.has(id) && done(true);
      const timer = setTimeout(() => done(false), ms);
      this.sub.on('event', check).on('snapshot', check);
    });
  }

  // Agents that do not report 7501 (Codex) also say nothing when a dialog waits for a key: look at
  // the bottom of their screen while they are not running a turn.
  async pollScreens() {
    if (this.polling) return;
    this.polling = true;
    try {
      for (const t of [...this.terms.values()]) {
        // An agent whose hooks report needs no guessing from its screen.
        if (t.state !== 'live' || t.reported || t.address.includes('/') || !agentOf(t) || titleSpins(t.title) || liveHook(t)) continue;
        let text = '';
        try {
          text = (await this.hc.call('terminal.read', { terminal: t.address, lines: 0 }, { timeout: 2000 })).text;
        } catch {
          continue;
        }
        const s = this.sideOf(t.address);
        const msg = dialogOf(text);
        if ((s.local.blocked || null) === msg) continue;
        const prev = view(t, s).state;
        s.local = msg ? { ...s.local, blocked: msg } : { ...s.local, blocked: undefined };
        this.track(t, { type: 'screen' }, prev);
        this.changed();
      }
    } finally {
      this.polling = false;
    }
  }

  sideOf(id) {
    let s = this.side.get(id);
    if (!s) this.side.set(id, (s = { local: {}, attentionAt: 0, seenAt: 0, claudeName: null }));
    return s;
  }

  list() {
    return ordered(
      [...this.terms.values()]
        .filter((t) => t.state === 'live')
        .map((t) => view(t, this.side.get(t.address)))
        .sort((a, b) => a.created - b.created),
      this.groups,
    );
  }

  // The rows `id` sorts among: its group, under the same parent.
  peers(id) {
    const rows = this.list();
    const byId = new Map(rows.map((r) => [r.id, r]));
    const row = byId.get(id);
    if (!row) return null;
    const parent = peerParent(row, byId);
    return { row, top: !parent, rows: rows.filter((r) => r.group === row.group && peerParent(r, byId) === parent) };
  }

  // Moves a row before another item of its group (a divider too, for a top row), or to the group's end: its
  // `jo.order` becomes the midpoint of its new neighbours' keys. Returns an error message for a move it refuses.
  async move(id, before) {
    const p = this.peers(id);
    if (!p) return '没有这个会话';
    const items = p.top ? lineup(this.list(), this.dividers, p.row.group) : p.rows.map((r) => ({ id: r.id, key: keyOf(r) }));
    const key = await this.keyAt(items.filter((x) => x.id !== id), before);
    if (key == null) return '只能在同一组里移动';
    await this.labelNow(id, { [L.order]: String(key) });
    this.changed();
    return null;
  }

  // The key that lands before `before` among `items` (null: at their end), or null when it is not one of them.
  async keyAt(items, before) {
    const i = before ? items.findIndex((x) => x.id === before) : items.length;
    if (i < 0) return null;
    return between(items[i - 1]?.key, items[i]?.key) ?? (await this.renumber(items)) + i - 0.5;
  }

  // The key that puts a new session right under `id`: a fork beside the conversation it came from, or a
  // session opened in `cwd`, when that folder is in the same group (null: first in its own group). A divider
  // right under `id` stays under the new one.
  async orderBelow(id, cwd) {
    const all = this.list();
    const byId = new Map(all.map((r) => [r.id, r]));
    let top = byId.get(id);
    if (!top || (cwd && projectRoot(cwd) !== top.root)) return null;
    while (peerParent(top, byId)) top = byId.get(top.parent);
    const items = lineup(all, this.dividers, top.group);
    const i = items.findIndex((x) => x.id === top.id);
    return between(items[i].key, items[i + 1]?.key) ?? (await this.renumber(items)) + i + 0.5;
  }

  // When repeated halving runs out of doubles, a group's rows and dividers get keys 0, 1, 2… in their order.
  async renumber(items) {
    for (const [i, x] of items.entries()) if (!x.divider) await this.labelNow(x.id, { [L.order]: String(i) });
    const keys = new Map(items.map((x, i) => [x.id, i]));
    if (items.some((x) => x.divider)) await this.updateDoc(DIVIDERS, (list) => list.map((d) => (keys.has(d.id) ? { ...d, key: keys.get(d.id) } : d)));
    return 0;
  }

  // Otty's 插入分隔符: a divider right under a row (under its top row, for a helper).
  async insertDivider(id) {
    const all = this.list();
    const byId = new Map(all.map((r) => [r.id, r]));
    let top = byId.get(id);
    if (!top) return '没有这个会话';
    while (peerParent(top, byId)) top = byId.get(top.parent);
    const items = lineup(all, this.dividers, top.group);
    const i = items.findIndex((x) => x.id === top.id);
    if (items[i + 1]?.divider) return '这一行下面已经有分隔符';
    const key = between(items[i].key, items[i + 1]?.key) ?? (await this.renumber(items)) + i + 0.5;
    const d = { id: 'd' + crypto.randomBytes(4).toString('hex'), group: top.group, key, text: '' };
    await this.updateDoc(DIVIDERS, (list) => [...list, d]);
    return null;
  }

  // A divider moves before another item of its group, or to its end, as a row does.
  async moveDivider(id, before) {
    const d = this.dividers.find((x) => x.id === id);
    if (!d) return '没有这个分隔符';
    const key = await this.keyAt(lineup(this.list(), this.dividers, d.group).filter((x) => x.id !== id), before);
    if (key == null) return '只能在同一组里移动';
    await this.updateDoc(DIVIDERS, (list) => list.map((x) => (x.id === id ? { ...x, key } : x)));
    return null;
  }

  placedDividers() {
    return placeDividers(this.list(), this.dividers);
  }

  // text: a heading in place of the line; null takes the divider away. No id: every divider goes.
  setDivider(id, text) {
    return this.updateDoc(DIVIDERS, (list) => (!id ? [] : text == null ? list.filter((d) => d.id !== id) : list.map((d) => (d.id === id ? { ...d, text } : d))));
  }

  // A project's group moves as a whole before another group (null: to the end). The document keeps every group
  // it knew in its place, those not shown now too, and names the shown ones it did not yet know in their order.
  async moveGroup(group, before) {
    const rows = this.list();
    const shown = new Set(rows.map((r) => r.group));
    if (!shown.has(group) || (before && !shown.has(before))) return '没有这个项目';
    if (before === group) return null;
    await this.updateDoc(GROUPS, (list) => {
      const names = [...new Set([...list, ...ordered(rows, list).map((r) => r.group)])].filter((g) => g !== group);
      names.splice(before ? names.indexOf(before) : names.length, 0, group);
      return names;
    });
    return null;
  }

  // A project's group shows `name` in place of its folder's; blank, or the folder's own, gives that back.
  async nameGroup(group, name) {
    if (!this.list().some((r) => r.group === group)) return '没有这个项目';
    await this.updateDoc(NAMES, (list) => [...list.filter((n) => n.group !== group), ...(name && name !== group ? [{ group, name }] : [])]);
    return null;
  }

  async loadDoc(name) {
    const { field, ok } = DOCS[name];
    try {
      const r = await this.hc.call('doc.get', { name });
      this[field] = Array.isArray(r.value) ? r.value.filter(ok) : [];
      this.versions[name] = r.version;
      this.changed();
    } catch (e) {
      this.log(`${field}: ${e.message}`);
    }
  }

  // Changes a document as `change` says, again on a conflict with another writer; one change at a time.
  updateDoc(name, change) {
    const { field, ok, what } = DOCS[name];
    const run = async () => {
      for (let i = 0; i < 3; i++) {
        const r = await this.hc.call('doc.get', { name });
        const list = change(Array.isArray(r.value) ? r.value.filter(ok) : []);
        try {
          const w = await this.hc.call('doc.set', { name, value: list, version: r.version ?? 0 });
          this[field] = list;
          this.versions[name] = w.version;
          this.changed();
          return;
        } catch (e) {
          if (e.kind !== 'conflict') throw e;
        }
      }
      throw new Error(`${what}同时被别处改了，再试一次`);
    };
    this.chains[name] = (this.chains[name] || Promise.resolve()).then(run, run);
    return this.chains[name];
  }

  get(id) {
    const t = this.terms.get(id);
    return t ? view(t, this.side.get(id)) : null;
  }

  // Coalesced, and only when a row really changed: a spinning title that cleans to the same text is no news.
  changed() {
    if (this.changeTimer) return;
    this.changeTimer = setTimeout(() => {
      this.changeTimer = null;
      const list = this.list();
      const dividers = placeDividers(list, this.dividers);
      const key = JSON.stringify([list, dividers, this.names]);
      if (key === this.lastKey) return;
      this.lastKey = key;
      this.emit('change', list, dividers, this.names);
    }, 40);
  }

  // Side facts and label upkeep for one terminal after a snapshot or an event.
  track(t, ev, prevState) {
    const id = t.address;
    const s = this.sideOf(id);
    if (t.state !== 'live' || id.includes('/')) return;
    // Coco and TRAE CLI Next run under the same names; the executable says which one this is.
    const fg = t.foreground;
    if (fg?.pid && !fg.exe && AGENTS.trae.bin.test(path.basename(String(fg.argv?.[0] || fg.name || '')))) fg.exe = this.traeOf(fg.pid).exe;
    const agent = agentOf(t);
    const labels = t.labels || {};

    // Agents that do not speak 7501 (Codex): a spinning title is a running turn; it stopping is done.
    // Codex also spins while it starts up, under a bare thread id: only a named thread ran a turn.
    if (agent && !t.reported && ev?.type === 'title') {
      if (titleSpins(t.title)) s.local = { working: true, turn: Boolean(cleanTitle(t.title, agent)) };
      else if (s.local.working) s.local = s.local.turn ? { doneAt: Date.now() } : {};
    }
    if (!agent) s.local = {};

    // A hook's session id is the conversation's current one (after /clear or /resume too); the files and
    // titles below are the fallback.
    const hook = liveHook(t, agent);
    if (agent === 'claude' && t.foreground?.pid) {
      const info = this.claudeSession(t.foreground.pid);
      // "derived" names are Claude's placeholder (<folder>-<n>); hook and /rename names are real titles.
      s.claudeName = info?.name && info.nameSource !== 'derived' ? info.name : null;
      const sid = hook?.sid || info?.sessionId;
      if (sid) this.setResume(t, { agent, id: sid });
    } else s.claudeName = null;
    if (agent === 'claude' || agent === 'codex') this.watchPrompt(t, agent, hook);
    else s.prompt = null;
    if (agent === 'codex') {
      const tid = hook?.sid || codexThreadId(t.title);
      const cur = decodeResume(labels[L.resume]);
      if (tid) this.setResume(t, { agent, id: tid });
      else if (!cur || cur.agent !== 'codex' || cur.pid !== t.pid) this.setResume(t, { agent, id: null });
    }
    if (agent === 'agy') {
      const cur = decodeResume(labels[L.resume]);
      if (!cur || cur.agent !== 'agy' || cur.pid !== t.pid || !cur.id) this.setResume(t, { agent, id: this.agyConversation(t.foreground.pid) });
    }
    // Coco names its conversation by the log it keeps open; TRAE CLI Next and Doubao reopen the folder's latest.
    if (agent === 'trae' || agent === 'traex' || agent === 'doubao') {
      const sid = agent === 'trae' ? this.traeOf(t.foreground.pid).id : null;
      const cur = decodeResume(labels[L.resume]);
      if (sid || !cur || cur.agent !== agent || cur.pid !== t.pid) this.setResume(t, { agent, id: sid });
    }

    if (agent) {
      const dir = t.foreground?.cwd;
      if (dir && labels[L.dir] !== dir) this.label(id, { [L.dir]: dir });
      const clean = s.claudeName || cleanTitle(t.title, agent);
      if (clean && labels[L.last] !== clean) this.label(id, { [L.last]: clean }, 3000);
    }

    // The agent left and the shell is back in the same program: nothing to reopen any more, and the row
    // goes by the shell's folder again, as Otty's does.
    const resume = decodeResume(labels[L.resume]);
    if (!agent && (!resume || resume.pid === t.pid) && t.foreground && isShell(t.foreground) && (resume || labels[L.dir])) {
      this.label(id, { ...(resume ? { [L.resume]: '' } : {}), ...(labels[L.dir] ? { [L.dir]: '' } : {}) });
    }
    // A new shell in a recovered terminal (the root pid changed): reopen the conversation it had.
    if (!agent && resume && t.pid && resume.pid !== t.pid && labels[L.resumed] !== String(t.pid)) {
      if (this.config.autoResume) this.resume(id).catch((e) => this.log(`resume ${id}: ${e.message}`));
    }

    // Only a real change counts as news; a snapshot after Jo restarts keeps the core's own times.
    const v = view(t, s);
    if (ev && v.state !== prevState) s.stateAt = Date.now();
    if (ev && v.state && ATTENTION.has(v.state) && v.state !== prevState) {
      s.attentionAt = Date.now();
      if (this.watched(id)) {
        s.seenAt = s.attentionAt + 1;
        this.label(id, { [L.seen]: String(s.seenAt) }, 1000);
      } else this.emit('attention', view(t, s), prevState);
    }
    // A hand mark that gave way goes from the labels too: the time that hid it lives only here, and a restart
    // would bring the mark back.
    if (ev && MARKS.has(labels[L.mark]) && !view(t, s).mark) this.label(id, { [L.mark]: '' });
  }

  setResume(t, { agent, id }) {
    const value = encodeResume({ agent, id, pid: t.pid, flags: keptFlags(agent, t.foreground?.argv) });
    if ((t.labels || {})[L.resume] !== value) this.label(t.address, { [L.resume]: value });
  }

  async resume(id, { manual = false } = {}) {
    const t = this.terms.get(id);
    const r = decodeResume(t?.labels?.[L.resume]);
    if (!t || !r || !t.pid || agentOf(t)) return false;
    const s = this.sideOf(id);
    if (s.resuming === t.pid && !manual) return false;
    s.resuming = t.pid;
    const line = resumeLine(r.agent, r.id, r.flags);
    try {
      await this.labelNow(id, { [L.resumed]: String(t.pid) });
      this.log(`resume ${id}: ${line}`);
      // terminal.send waits for the new shell to go quiet (its rc files) before it types.
      await this.hc.call('terminal.send', { terminal: id, text: line }, { timeout: 70000 });
    } catch (e) {
      s.resuming = null;
      throw e;
    }
    return true;
  }

  claudeSession(pid) {
    for (const dir of this.claudeDirs) {
      try {
        const j = JSON.parse(fs.readFileSync(path.join(dir, 'sessions', `${pid}.json`), 'utf8'));
        if (j && j.pid === pid) return j;
      } catch {}
    }
    return null;
  }

  // The conversation id behind a row, for /api/session-id; kept out of the broadcast list.
  sessionId(id) {
    const t = this.terms.get(id);
    return t && t.state === 'live' ? sessionIdOf(t) : null;
  }

  // What /api/fork runs: a copy of the row's conversation with the flags it ran with, in the folder it
  // ran in (Claude finds a conversation by its folder). null when the row is no agent's or its id is
  // unknown.
  forkOf(id) {
    const t = this.terms.get(id);
    if (!t || t.state !== 'live') return null;
    const agent = agentOf(t);
    const r = decodeResume(t.labels?.[L.resume]);
    const which = agent || (r && r.pid !== t.pid ? r.agent : null);
    const line = which && forkLine(which, sessionIdOf(t, agent), agent ? t.foreground?.argv : r.flags);
    return line ? { line, cwd: (agent && t.foreground?.cwd) || t.labels?.[L.dir] || t.cwd } : null;
  }

  // What ⇧⌘T needs to bring a closed row back: its folder, its own name, its place, and the line that
  // reopens its conversation (none for a plain shell).
  // The line under a title in the hover card and the inbox, read when asked and never kept: an agent's
  // current command or last reply from its transcript, or the last two lines a shell printed.
  async card(id) {
    const t = this.terms.get(id);
    if (!t) return null;
    const agent = t.state === 'live' ? agentOf(t) : null;
    if (agent) {
      const file = agent === 'agy' ? null : this.transcriptOf(t, agent, liveHook(t, agent));
      return { lines: [file && cardLine(readTail(file, 256 * 1024), agent)].filter(Boolean) };
    }
    let text = '';
    try {
      text = (await this.hc.call('terminal.read', { terminal: id, lines: 0 }, { timeout: 2000 })).text;
    } catch {
      return { lines: [] };
    }
    const rows = String(text).split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());
    // At its prompt the shell's last row is the prompt itself, which says nothing.
    if (!t.foreground || isShell(t.foreground)) rows.pop();
    return { lines: rows.slice(-2).map((l) => l.slice(0, 160)) };
  }

  // The dialog an agent waits on, read from its screen when asked and never kept, for a phone to answer from the
  // list; null when it waits on none Jo can read.
  async ask(id) {
    const t = this.terms.get(id);
    if (this.get(id)?.state !== 'blocked') return null;
    let text = '';
    try {
      text = (await this.hc.call('terminal.read', { terminal: id, lines: 0 }, { timeout: 2000 })).text;
    } catch {
      return null;
    }
    const a = askOf(String(text).split('\n'), t.cols || 80);
    return a && { ...a, key: askKey(id, a) };
  }

  // Picks option k of the dialog `key` names: read again first, so a dialog that moved on in the meantime is left
  // alone; then the arrows to it and Enter, a key at a time as fingers press them.
  async answer(id, k, key) {
    const a = await this.ask(id);
    if (!a || a.key !== key || !a.options[k]) return { error: '对话框已经变了，打开会话看看' };
    const d = k - a.selected;
    const keys = [...Array(Math.abs(d)).fill(d > 0 ? 'down' : 'up'), 'enter'];
    for (const [i, name] of keys.entries()) {
      if (i) await new Promise((r) => setTimeout(r, name === 'enter' ? 150 : 70));
      await this.hc.call('terminal.keys', { terminal: id, keys: [name] }, { timeout: 5000 });
    }
    return { ok: true };
  }

  closedOf(id) {
    const t = this.terms.get(id);
    if (!t) return null;
    const agent = t.state === 'live' ? agentOf(t) : null;
    const r = decodeResume(t.labels?.[L.resume]);
    const which = agent || (r && r.pid !== t.pid ? r.agent : null);
    const sid = agent ? sessionIdOf(t, agent) : r?.id;
    const argv = agent ? t.foreground?.argv : r?.flags;
    const line = which && sid ? resumeLine(which, sid, argv) : '';
    const cwd = (agent && t.foreground?.cwd) || (which && t.labels?.[L.dir]) || t.foreground?.cwd || t.cwd;
    // agent, sid and flags: what the closed-session history (server/history.js) keeps of it.
    const conv = line ? { agent: which, sid, flags: keptFlags(which, argv) } : { agent: null, sid: null, flags: [] };
    return { cwd, title: t.labels?.[L.title] || '', line, order: t.labels?.[L.order] ?? null, ...conv };
  }

  // Your last prompt, from the agent's own transcript into memory only (never a label or a file), read
  // again shortly after the transcript grows.
  watchPrompt(t, agent, hook) {
    const s = this.sideOf(t.address);
    const file = this.transcriptOf(t, agent, hook);
    let size = -1;
    try {
      size = file ? fs.statSync(file).size : -1;
    } catch {}
    if (size < 0 || (s.promptFile === file && s.promptSize === size)) return;
    s.promptFile = file;
    s.promptSize = size;
    const read = () => {
      // Long tool output can bury the prompt: look further back once before giving up.
      const p = lastPrompt(readTail(file, 256 * 1024), agent) ?? (size > 256 * 1024 ? lastPrompt(readTail(file, 4 * 1024 * 1024), agent) : null);
      if (p !== null && p !== s.prompt) {
        s.prompt = p;
        this.changed();
      }
    };
    const later = (ms, then) => {
      s.promptTimer = setTimeout(() => (read(), then?.()), ms);
      s.promptTimer.unref?.();
    };
    clearTimeout(s.promptTimer);
    // The agent can write the prompt after the last event around it (a turn a hook stopped): look again.
    later(500, () => later(2500));
  }

  // The conversation a phone shows as a chat (server/chat.js): Claude's or Codex's, while it runs in this terminal.
  chatOf(id) {
    const t = this.terms.get(id);
    const agent = t?.state === 'live' ? agentOf(t) : null;
    if (agent !== 'claude' && agent !== 'codex') return null;
    return { agent, file: this.transcriptOf(t, agent, liveHook(t, agent)) };
  }

  // A hook names the transcript; it is read only inside the agents' own session folders. Without hooks,
  // Claude's and Codex's are found by their session ids.
  transcriptOf(t, agent, hook) {
    const f = hook?.transcript;
    if (f && f.endsWith('.jsonl') && this.transcriptRoots().some((r) => f.startsWith(r + path.sep))) return path.resolve(f) === f ? f : null;
    if (agent === 'codex') {
      const sid = sessionIdOf(t, agent, hook);
      return sid ? this.codexTranscript(sid) : null;
    }
    if (agent !== 'claude' || !t.foreground?.pid) return null;
    const sid = hook?.sid || this.claudeSession(t.foreground.pid)?.sessionId;
    return sid ? this.claudeTranscript(sid) : null;
  }

  transcriptRoots() {
    return [...this.claudeDirs.map((d) => path.join(d, 'projects')), codexSessions()];
  }

  claudeTranscript(sid) {
    const c = this.transcripts || (this.transcripts = new Map());
    const hit = c.get(sid);
    if (hit && (hit.file || Date.now() - hit.at < 10000)) return hit.file;
    let file = null;
    if (/^[\w-]+$/.test(sid)) {
      for (const dir of this.claudeDirs) {
        try {
          for (const d of fs.readdirSync(path.join(dir, 'projects'))) {
            const f = path.join(dir, 'projects', d, `${sid}.jsonl`);
            if (fs.existsSync(f)) {
              file = f;
              break;
            }
          }
        } catch {}
        if (file) break;
      }
    }
    c.set(sid, { file, at: Date.now() });
    return file;
  }

  // Codex keeps a conversation in <CODEX_HOME>/sessions/<year>/<month>/<day>/rollout-<time>-<id>.jsonl;
  // the newest days are looked at first.
  codexTranscript(sid) {
    const c = this.transcripts || (this.transcripts = new Map());
    const hit = c.get(sid);
    if (hit && (hit.file || Date.now() - hit.at < 10000)) return hit.file;
    const newest = (d) => {
      try {
        return fs.readdirSync(d).sort().reverse().map((n) => path.join(d, n));
      } catch {
        return [];
      }
    };
    let file = null;
    if (/^[\w-]+$/.test(sid)) {
      const days = newest(codexSessions()).flatMap(newest).flatMap(newest);
      for (const d of days) {
        file = newest(d).find((f) => f.endsWith(`-${sid}.jsonl`)) || null;
        if (file) break;
      }
    }
    c.set(sid, { file, at: Date.now() });
    return file;
  }

  // agy holds a lock file per open conversation under its data dir: …/presence/<conversation>.lock.
  agyConversation(pid) {
    const s = this.agyCache || (this.agyCache = new Map());
    const hit = s.get(pid);
    if (hit && Date.now() - hit.at < 30000) return hit.id;
    let id = null;
    try {
      const out = this.config.exec('lsof', ['-p', String(pid), '-Fn']);
      const m = out.match(/presence\/([^/\n]+)\.lock/);
      if (m) id = m[1];
    } catch {}
    s.set(pid, { id, at: Date.now() });
    return id;
  }

  // TRAE CLI's executable, and Coco's conversation: it keeps …/coco/sessions/<id>/session.log open.
  traeOf(pid) {
    const s = this.traeCache || (this.traeCache = new Map());
    const hit = s.get(pid);
    if (hit && Date.now() - hit.at < 30000) return hit;
    const r = { exe: null, id: null, at: Date.now() };
    try {
      const out = this.config.exec('lsof', ['-p', String(pid), '-Ffn']);
      r.exe = out.match(/^ftxt\nn(.+)$/m)?.[1] || null;
      r.id = out.match(/\/coco\/sessions\/([\w-]+)\/session\.log$/m)?.[1] || null;
    } catch {}
    s.set(pid, r);
    return r;
  }

  // Label writes are coalesced per terminal so a title that changes every second costs one write.
  label(id, labels, delay = 300) {
    const cur = this.labelTimers.get(id) || { labels: {} };
    Object.assign(cur.labels, labels);
    clearTimeout(cur.timer);
    cur.timer = setTimeout(() => {
      this.labelTimers.delete(id);
      this.hc.call('terminal.label', { terminal: id, labels: cur.labels }).catch((e) => this.log(`label ${id}: ${e.message}`));
    }, delay);
    this.labelTimers.set(id, cur);
  }

  labelNow(id, labels) {
    return this.hc.call('terminal.label', { terminal: id, labels });
  }

  // Presence: which client looks at which session, and whether that window is in front.
  setViewer(client, id, active) {
    if (id) this.viewers.set(client, { id, active, at: Date.now() });
    else this.viewers.delete(client);
    if (id && active) this.markSeen(id);
  }

  watched(id) {
    for (const v of this.viewers.values()) if (v.id === id && v.active) return true;
    return false;
  }

  present() {
    for (const v of this.viewers.values()) if (v.active) return true;
    return false;
  }

  markSeen(id) {
    const t = this.terms.get(id);
    if (!t) return;
    const s = this.sideOf(id);
    const v = view(t, s);
    s.seenAt = Date.now();
    if (v.unread) {
      // A hand-set unread mark ends with the next look, like an agent's news.
      this.label(id, { [L.seen]: String(s.seenAt), ...(t.labels?.[L.unread] ? { [L.unread]: '' } : {}) }, 100);
      this.changed();
    }
  }
}
