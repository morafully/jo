// Jo web app: the list on the left, one terminal on the right. On a phone, one of the two at a time.
import { Terminal } from '/vendor/xterm.mjs';
import { FitAddon } from '/vendor/addon-fit.mjs';
import { Unicode11Addon } from '/vendor/addon-unicode11.mjs';
import { SearchAddon } from '/vendor/addon-search.mjs';
import { TAIL, urlsAt, pathsAt, spacedPathsAt, longestFirst, resolvePath, droppedImages } from '/links.js';

const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const store = {
  get: (k, d) => {
    try {
      const v = localStorage.getItem('jo.' + k);
      return v == null ? d : JSON.parse(v);
    } catch {
      return d;
    }
  },
  set: (k, v) => {
    try {
      localStorage.setItem('jo.' + k, JSON.stringify(v));
    } catch {}
  },
};
const mac = window.webkit?.messageHandlers?.jo;
const native = (m) => mac && mac.postMessage(m);
if (mac) document.documentElement.classList.add('app-mac');
// A touch screen, not a narrow window: a narrow Mac window stays two columns, as Otty's does.
const phone = () => matchMedia('(max-width: 720px) and (pointer: coarse)').matches;
const wsBase = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`;
const enc = new TextEncoder();

// The token arrives once in the URL fragment (#k=…, never sent to a server) and stays in this browser.
const hash = new URLSearchParams(location.hash.slice(1));
let token = hash.get('k') || store.get('k', null);
if (hash.get('k')) store.set('k', token);
let wanted = hash.get('s');
if (location.hash) history.replaceState(null, '', location.pathname + location.search);

const THEME = {
  background: '#fbfaf6',
  foreground: '#1d1c1a',
  cursor: '#1d1c1a',
  cursorAccent: '#fbfaf6',
  selectionBackground: 'rgba(45, 94, 76, 0.16)',
  black: '#1d1c1a', red: '#a73f3b', green: '#2f6a47', yellow: '#94651c',
  blue: '#36698c', magenta: '#74508a', cyan: '#2c7470', white: '#57554f',
  brightBlack: '#8a877e', brightRed: '#c45f56', brightGreen: '#4e8c63', brightYellow: '#b5813f',
  brightBlue: '#5b88ab', brightMagenta: '#9473a3', brightCyan: '#4c9a95', brightWhite: '#2b2a27',
};

let sessions = [];
let dividers = []; // [{id, group, text, before}]: before that row, or under the group's last (null)
let names = new Map(); // a project's group → the name it shows in place of its folder's, renamed on its heading
const groupLabel = (group) => names.get(group) || group;
let coreUp = true;
let autoResume = true;
let current = null;
let view = null;
let editing = null;
let edits = new Map(); // terminal id → the text `jo edit` waits on (Ctrl+G in Claude)
const collapsed = new Set(store.get('collapsed', []));
const rows = new Map();
const heads = new Map(); // a project's group → its heading's name, as the list now shows it
const painted = new WeakMap(); // row → what it shows, so a list push repaints only the rows it changed
let structure = '';
let badge = null; // the Dock's, as last sent to the Mac app

async function api(path, body) {
  const opt = { method: body === undefined ? 'GET' : 'POST', headers: { authorization: `Bearer ${token}` } };
  if (body instanceof Blob) opt.body = body;
  else if (body !== undefined) {
    opt.body = JSON.stringify(body);
    opt.headers['content-type'] = 'application/json';
  }
  const res = await fetch(path, opt);
  if (res.status === 401) {
    showLogin();
    throw new Error('令牌不对');
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || res.statusText);
  return j;
}

/* ── state channel ───────────────────────────────── */
let sws = null;
let swsDelay = 500;
function connectState() {
  sws = new WebSocket(`${wsBase}/ws?k=${encodeURIComponent(token)}`);
  sws.onopen = () => {
    swsDelay = 500;
    reportView();
  };
  sws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.t === 'sessions') {
      sessions = m.list;
      dividers = m.dividers || [];
      names = new Map((m.names || []).map((n) => [n.group, n.name]));
      settled?.();
      coreUp = m.core;
      onSessions();
    } else if (m.t === 'core') {
      coreUp = m.up;
      render();
    } else if (m.t === 'edits') {
      edits = new Map(m.list.map((e) => [e.id, e.text]));
      paintEdit();
    }
  };
  sws.onclose = () => {
    setTimeout(connectState, swsDelay);
    swsDelay = Math.min(swsDelay * 2, 8000);
  };
}

function active() {
  if (document.visibilityState !== 'visible') return false;
  return phone() ? document.body.classList.contains('show-term') : document.hasFocus();
}
function reportView() {
  if (sws?.readyState === 1) sws.send(JSON.stringify({ t: 'view', id: current, active: active() }));
  if (view?.ws?.readyState === 1) view.ws.send(JSON.stringify({ t: 'focus', on: active() }));
}

let pending = null; // a session just created, not in the list yet
function onSessions() {
  const ids = new Set(sessions.map((s) => s.id));
  for (const v of kept.values()) if (!ids.has(v.id)) dropKept(v);
  const waiting = pending && pending.id === current && Date.now() - pending.at < 5000;
  if (wanted && ids.has(wanted)) {
    const w = wanted;
    wanted = null;
    select(w);
  } else if (!current || (!ids.has(current) && !waiting)) {
    const prev = store.get('current', null);
    const next = !current && prev && ids.has(prev) ? prev : neighbor(current);
    if (next && !phone()) select(next, { focus: document.hasFocus() && !editing });
    else if (!next) {
      current = null;
      closeView();
    }
  }
  render();
}

let order = [];
function neighbor(id) {
  if (!sessions.length) return null;
  const i = order.indexOf(id);
  const list = sessions.map((s) => s.id);
  if (i < 0) return list[0];
  for (let d = 1; d < order.length; d++) {
    for (const j of [i + d, i - d]) if (order[j] && list.includes(order[j])) return order[j];
  }
  return list[0];
}

/* ── list ────────────────────────────────────────── */
// Otty's Group By: by project (the folder an agent or shell runs in), one list, or by the day a session began.
let grouping = store.get('grouping', 'project');
const DAY = 864e5;
function grouped() {
  if (grouping === 'none') return [{ name: '', root: null, items: sessions }];
  const today = new Date().setHours(0, 0, 0, 0);
  const day = (s) => (s.created >= today ? '今天' : s.created >= today - DAY ? '昨天' : s.created >= today - 6 * DAY ? '最近 7 天' : '更早');
  const list = grouping === 'date' ? [...sessions].sort((a, b) => b.created - a.created) : sessions;
  const map = new Map();
  for (const s of list) {
    const name = grouping === 'date' ? day(s) : s.group;
    if (!map.has(name)) map.set(name, { name, root: grouping === 'date' ? null : s.root, items: [] });
    map.get(name).items.push(s);
  }
  return [...map.values()];
}

function render() {
  // The list waits while a row is in the air, and after a drop until the server has the new order.
  if (dragging || settling) return;
  const gs = grouped();
  const key = grouping + JSON.stringify([gs.map((g) => [g.name, collapsed.has(g.name), g.items.map((s) => s.id)]), dividers, [...names]]);
  if (key !== structure && !editing) {
    structure = key;
    rebuild(gs);
  }
  for (const s of sessions) if (rows.has(s.id)) paintRow(rows.get(s.id), s);
  order = gs.flatMap((g) => g.items.map((s) => s.id));

  const needs = sessions.filter((s) => (s.state === 'blocked' && !s.cleared) || s.unread);
  $('#needs').textContent = !coreUp ? '' : needs.length ? `${needs.length} 个待处理` : '';
  $('#needs').classList.toggle('core', !coreUp);
  if (!coreUp) $('#needs').textContent = '终端服务未连接';
  $('#t-bell').classList.toggle('on', coreUp && needs.length > 0);
  if (document.body.classList.contains('inbox')) paintInbox();
  document.title = needs.length ? `(${needs.length}) Jo` : 'Jo';
  const b = needs.length ? String(needs.length) : '';
  if (b !== badge) native({ badge: (badge = b) });

  const empty = $('#empty');
  empty.hidden = sessions.length > 0;
  if (!sessions.length) {
    empty.innerHTML = '<div>还没有会话<br><kbd>⌘T</kbd> 在当前目录开 shell　<kbd>⌘N</kbd> 选目录和 AI</div>';
  }
  paintBar();
  paintQueue();
  banner();
}

function rebuild(gs) {
  const list = $('#list');
  const frag = document.createDocumentFragment();
  rows.clear();
  heads.clear();
  flow.clear();
  // Dividers belong to a project's order, which a day's group does not keep: above a row, or under the
  // group's last one.
  const at = new Map();
  if (grouping !== 'date') for (const d of dividers) at.set(d.before ?? '\0' + d.group, [...(at.get(d.before ?? '\0' + d.group) || []), d]);
  const last = new Map(sessions.map((s) => [s.group, s.id]));
  const byId = new Map(sessions.map((s) => [s.id, s]));
  // A phone shows the list alone; the terminal column's empty note is not on screen.
  if (!gs.length && phone()) frag.append(el('div', 'list-empty', '还没有会话，点左下角 ＋ 新建'));
  for (const g of gs) {
    const box = el('div', 'group' + (collapsed.has(g.name) ? ' collapsed' : ''));
    const head = el('div', 'ghead');
    const name = el('span', 'gname', g.root ? groupLabel(g.name) : g.name);
    name.title = g.root;
    if (g.root) heads.set(g.name, name);
    const add = el('button', 'gnew', '+');
    add.dataset.tip = tilde(g.root);
    add.onclick = (e) => {
      e.stopPropagation();
      // A tap on a phone asks first; a stray one should not leave a shell behind.
      phone() ? openNew(g.root) : create({ cwd: g.root });
    };
    // A day's group has no folder to open a shell in.
    if (g.root) head.append(name, add);
    else head.append(name);
    head.onclick = () => {
      collapsed.has(g.name) ? collapsed.delete(g.name) : collapsed.add(g.name);
      store.set('collapsed', [...collapsed]);
      render();
    };
    // A project's heading takes another name on a double click (its two clicks fold it and unfold it again).
    if (g.root) head.ondblclick = () => renameGroup(g);
    // A project's group moves as a whole by its heading, among the other projects.
    if (grouping === 'project' && !phone()) draggable(box, g.name, PROJECTS, '', head);
    // One list has no heading.
    if (g.name) box.append(head);
    for (const s of g.items) {
      for (const d of at.get(s.id) || []) box.append(divider(d));
      const row = el('div', 'row');
      row.dataset.id = s.id;
      row.append(el('span', 'child'), el('span', 'title'), el('span', 'tagslot'), el('span', 'gap'), el('span', 'meta'), el('span', 'ind'));
      row.onclick = () => select(s.id);
      row.ondblclick = () => rename(s.id);
      if (!phone()) {
        row.oncontextmenu = (e) => rowMenu(e, s.id);
        row.onmouseenter = () => hoverCard(row, s.id);
        row.onmouseleave = () => hoverCard(null);
        const x = el('button', 'rx');
        x.dataset.tip = '关闭';
        x.dataset.keys = '⌘ W';
        x.innerHTML = '<svg viewBox="0 0 16 16"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg>';
        x.onclick = (e) => (e.stopPropagation(), closeCurrent(s.id));
        row.append(x);
        // A helper moves among its siblings, under the session that started it.
        if (grouping !== 'date') draggable(row, s.id, s.group, s.parent && byId.get(s.parent)?.group === s.group ? s.parent : '');
      }
      rows.set(s.id, row);
      box.append(row);
      if (last.get(s.group) === s.id) for (const d of at.get('\0' + s.group) || []) box.append(divider(d));
    }
    frag.append(box);
  }
  list.replaceChildren(frag);
}

function indicator(node, s) {
  let cls = '';
  // 清除徽章 put the agent's own state away until its next news.
  const state = s.cleared ? null : s.state;
  if (s.recovering) cls = 'recovering';
  else if (s.resumable) cls = autoResume ? 'recovering' : 'resume';
  // Marked by hand (标记标签页): it stays until cleared, under only a question waiting for you.
  else if (s.mark && state !== 'blocked') cls = s.mark === 'failed' ? 'error' : 'working';
  else if (state === 'working') cls = 'working';
  else if (state === 'blocked') cls = 'blocked';
  // Done or failed while you were away, or marked unread by hand.
  else if (s.unread) cls = s.state === 'error' ? 'error' : 'done';
  const want = 'ind' + (cls ? ' ' + cls : '') + (cls === 'working' && s.bg ? ' bg' : '');
  if (node.className !== want) node.className = want;
  const marked = s.mark && cls !== 'blocked' && cls !== 'resume' && cls !== 'recovering';
  const tip = marked ? (s.mark === 'failed' ? '标为失败' : '标为处理中') : { working: '运行中', blocked: s.msg || '需要你', done: '完成了，还没看', error: s.msg || '出错了', resume: '点这里恢复上次的会话', recovering: '恢复中' }[cls] || '';
  node.title = tip;
  node.textContent = cls === 'resume' ? '↻' : '';
  node.onclick = cls === 'resume' ? (e) => (e.stopPropagation(), resume(s.id)) : null;
}

// Which AI runs, as its own mark (Claude's star, Codex's knot, agy's A, TRAE's frame, Doubao's face); its name on hover.
const AI_MARK = { claude: '/ai/claude.png', codex: '/ai/codex.png', agy: '/ai/agy.png', trae: '/ai/trae.png', traex: '/ai/trae.png', doubao: '/ai/doubao.png' };
const LABEL = { claude: 'Claude', codex: 'Codex', agy: 'agy', trae: 'TRAE', traex: 'TRAE', doubao: '豆包' };
// The command that starts an AI, where it is not the AI's own name.
const RUN = { trae: 'traecli' };
function aiMark(agent) {
  const i = el('img', 'ai');
  i.src = AI_MARK[agent];
  i.alt = i.title = LABEL[agent];
  i.draggable = false;
  return i;
}

function tag(slot, s) {
  const want = s.agent || '';
  if (slot.dataset.agent === want) return;
  slot.dataset.agent = want;
  slot.replaceChildren(...(AI_MARK[s.agent] ? [aiMark(s.agent)] : []));
}

// iOS Safari does not apply 'halt', so there 【】 give up the empty half of their width by a negative margin; a
// row's title takes Otty's spacing the same way, the first and last of them marked (style.css).
function setTitle(node, text) {
  if (!ios && !node.classList.contains('title')) return void (node.textContent = text);
  const parts = text.split(/([【】])/).filter(Boolean);
  const last = parts.length - 1;
  node.replaceChildren(...parts.map((p, i) => (p === '【' ? el('span', i ? 'p-open' : 'p-open p-lead', p) : p === '】' ? el('span', i < last ? 'p-close' : 'p-close p-tail', p) : p)));
}

function paintRow(row, s) {
  const key = JSON.stringify(s) + (s.id === current) + (editing === s.id) + autoResume + phone();
  if (painted.get(row) === key) return;
  painted.set(row, key);
  row.classList.toggle('active', s.id === current);
  row.querySelector('.child').textContent = s.parent ? '↳' : '';
  const t = row.querySelector('.title');
  if (t && editing !== s.id && t.textContent !== s.title) setTitle(t, s.title);
  tag(row.querySelector('.tagslot'), s);
  // As in Otty the row names no tool or to-do count, only the mark at its end; Jo adds the prompts
  // waiting their turn.
  const m = row.querySelector('.meta');
  const text = s.queue?.length ? `+${s.queue.length}` : '';
  if (m.textContent !== text) m.textContent = text;
  const ind = row.querySelector('.ind');
  indicator(ind, s);
  // The hover card says it; a native tooltip on top would say it twice.
  if (!phone() && !ind.classList.contains('resume')) ind.title = '';
}

function paintBar() {
  const s = sessions.find((x) => x.id === current);
  setTitle($('#bar-title'), s ? s.title : '');
  tag($('#bar-tag'), s || {});
  const ind = $('#bar-ind');
  ind.className = 'ind';
  if (s) indicator(ind, s);
}

/* ── list: dividers, menus, order, hover ─────────── */
// A line in a project's group, as Otty's tab dividers: what is in progress above, what is done below. Words
// make it a heading instead. It moves by dragging, as rows do, and stays put while rows move or close.
function divider(dv) {
  const d = el('div', 'divider');
  d.append(el('span', null, dv.text));
  d.ondblclick = () => editDivider(d, dv);
  d.oncontextmenu = (e) =>
    menu(e, [
      [dv.text ? '编辑文字...' : '设置文字...', () => editDivider(d, dv)],
      ...(dv.text ? [['清除文字', () => api('/api/divider', { id: dv.id, text: '' }).catch(toast)]] : []),
      ['删除分隔符', () => api('/api/divider', { id: dv.id, off: true }).catch(toast)],
    ]);
  if (!phone()) draggable(d, dv.id, dv.group);
  return d;
}

function editDivider(d, dv) {
  editing = 'divider';
  const input = el('input', 'rename');
  input.value = dv.text;
  input.placeholder = '分隔线文字，可留空';
  d.replaceChildren(input);
  input.focus();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    editing = null;
    if (save) await api('/api/divider', { id: dv.id, text: input.value.trim() }).catch(toast);
    structure = '';
    render();
  };
  input.onkeydown = (e) => {
    e.stopPropagation();
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  };
  input.onblur = () => finish(true);
}

// An item is [label, fn, {key, disabled, checked, icon, file, app, sub}] or '-': `sub` is a submenu's items, `file`
// and `app` (a bundle id) lend the Mac's menu their Finder icon, `icon` is an element only the page can draw.
let menuEl = null;
const nativeMenu = window.webkit?.messageHandlers?.joMenu;
function menu(e, items) {
  e.preventDefault();
  e.stopPropagation();
  closeMenu();
  hoverCard(null);
  // The Mac app draws the menu as the system does, as Otty's are.
  if (nativeMenu && !items.some((it) => it[2]?.icon)) {
    const fns = [];
    nativeMenu.postMessage({ x: e.clientX, y: e.clientY, items: nativeItems(items, fns) }).then((i) => i != null && fns[i]?.(), () => {});
    return;
  }
  menuEl = menuBox(items);
  document.body.append(menuEl);
  place(menuEl, e.clientX, e.clientY);
}

function nativeItems(items, fns) {
  return items.map((it) => {
    if (it === '-') return { sep: true };
    const [title, fn, opt = {}] = it;
    const n = { title, disabled: Boolean(opt.disabled), key: opt.key, checked: opt.checked, file: opt.file, app: opt.app };
    if (opt.sub) n.sub = nativeItems(opt.sub, fns);
    else if (fn) n.id = fns.push(fn) - 1;
    return n;
  });
}

function menuBox(items) {
  const m = el('div', 'menu');
  // A folder's icon only moves its own words along, as in the Mac's menus.
  const marks = items.some((it) => it[2]?.icon || it[2]?.checked != null);
  let open = null;
  for (const it of items) {
    if (it === '-') {
      m.append(el('div', 'sep'));
      continue;
    }
    const [label, fn, opt = {}] = it;
    const b = el('button', null, label);
    // With marks in the list, an item without one keeps their room, so the words line up.
    const mark = opt.icon || (opt.file && Object.assign(el('span', 'ai fold'), { innerHTML: FOLDER })) || (opt.checked && el('span', 'ai', '✓'));
    if (mark || marks) b.prepend(mark || el('span', 'ai'));
    if (opt.key) b.append(el('kbd', null, opt.key));
    if (opt.sub) b.append(el('span', 'more', '›'));
    b.disabled = Boolean(opt.disabled || (!fn && !opt.sub));
    // A submenu opens beside its item while the pointer is on it, and closes when the pointer takes another.
    b.onmouseenter = () => {
      if (open?.item === b) return;
      open?.box.remove();
      open = null;
      if (!opt.sub || b.disabled) return;
      const box = menuBox(opt.sub);
      m.append(box);
      const r = b.getBoundingClientRect();
      const w = box.getBoundingClientRect().width;
      place(box, r.right + w + 2 > innerWidth ? r.left - w - 2 : r.right + 2, r.top - 4);
      open = { item: b, box };
    };
    b.onclick = () => {
      if (opt.sub) return;
      closeMenu();
      fn();
    };
    m.append(b);
  }
  return m;
}

function place(m, x, y) {
  const r = m.getBoundingClientRect();
  m.style.left = Math.max(6, Math.min(x, innerWidth - r.width - 6)) + 'px';
  m.style.top = Math.max(6, Math.min(y, innerHeight - r.height - 6)) + 'px';
}
function closeMenu() {
  menuEl?.remove();
  menuEl = null;
}
// The button that opened a menu closes it again with its own click.
addEventListener('mousedown', (e) => menuEl && !menuEl.contains(e.target) && !menuEl.opener?.contains(e.target) && closeMenu(), true);
addEventListener('blur', closeMenu);
$('#list').addEventListener('scroll', () => (closeMenu(), hoverCard(null)));

// The editors Otty was set up to open projects with (open-with-app in ~/.config/otty/config.toml), then Finder and
// Terminal, as its 打开方式 lists them.
const OPEN_WITH = [['VS Code', 'com.microsoft.VSCode'], ['Cursor', 'com.todesktop.230313mzl4w4u92'], ['Xcode', 'com.apple.dt.Xcode'], ['访达', 'com.apple.finder'], ['终端', 'com.apple.Terminal']];
// A row's menu, in Otty's order and words. Split and 将标签页移至新窗口 are left out: Jo has one terminal and one
// window. Its own forks and conversation ids sit beside 复制标签页 and in About this Tab.
function rowMenu(e, id) {
  const s = sessions.find((x) => x.id === id);
  if (!s) return;
  const dir = s.dir || s.root;
  const g = grouped().find((x) => x.items.includes(s));
  const rest = g.items.filter((x) => x !== s);
  const below = g.items.slice(g.items.indexOf(s) + 1);
  const peers = peersOf(s);
  const i = peers.indexOf(s);
  const byDate = grouping === 'date';
  const mark = (m) => () => api('/api/mark', { id, mark: m }).catch(toast);
  const items = [
    ['重命名标签页...', () => rename(id), { key: '⌘R' }],
    ['设置前缀...', () => setPrefix(s)],
    ['标记标签页', null, { sub: [
      ['未读', () => api('/api/unseen', { id }).catch(toast), { checked: s.unread }],
      ['处理中', mark('processing'), { checked: s.mark === 'processing' }],
      ['失败', mark('failed'), { checked: s.mark === 'failed' }],
    ] }],
    // Always here, a level up: one click to clear, with or without a badge on the row.
    ['清除徽章', mark('')],
    '-',
    [tilde(dir).replace(/^(.{0,3}).{2,}(.{36})$/, '$1…$2'), null, { disabled: true, file: dir }],
    ['拷贝路径', () => copy(dir)],
  ];
  if (mac) {
    items.push(
      ['在访达中显示', () => native({ open: { path: dir, reveal: true } })],
      ['打开方式', null, { sub: OPEN_WITH.map(([name, app]) => [name, () => native({ open: { path: dir, app } }), { app }]) }],
    );
  }
  items.push(
    '-',
    ['关闭标签页', () => closeCurrent(id), { key: '⌘W' }],
    ['关闭其他标签页', () => closeMany(rest, s), { disabled: !rest.length }],
    ['关闭下方标签页', () => closeMany(below, s), { disabled: !below.length }],
    '-',
    ['移动', null, { disabled: byDate, sub: [
      ['上移', () => api('/api/order', { id, before: peers[i - 1].id }).catch(toast), { disabled: i < 1 }],
      ['下移', () => api('/api/order', { id, before: peers[i + 2]?.id ?? null }).catch(toast), { disabled: i < 0 || i >= peers.length - 1 }],
    ] }],
    ['分组方式', null, { sub: groupItems() }],
    ['复制标签页', () => create({ cwd: s.cwd || dir, after: id })],
    ['分叉会话', () => fork(id), { disabled: !s.hasSession }],
    '-',
    insertDivider(s),
    '-',
    ['About this Tab', null, { sub: [
      [`标签页 ID：${s.id}`, null],
      [`打开时间：${new Date(s.created).toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' })}`, null],
      ...(s.machine ? [[`打开自：${s.machine}`, null]] : []),
      '-',
      ['复制标签页 ID', () => copy(s.id)],
      ['复制会话 ID', () => copySessionId(id), { disabled: !s.hasSession }],
    ] }],
  );
  menu(e, items);
}

// Otty puts a divider under the row (under its top row, for a helper), the last one of its group too; one there
// at most. A day's group and the inbox show no dividers.
function insertDivider(s) {
  const byId = new Map(sessions.map((x) => [x.id, x]));
  let top = s;
  while (top?.parent && byId.get(top.parent)?.group === top.group) top = byId.get(top.parent);
  const peers = top ? peersOf(top) : [];
  const next = peers[peers.indexOf(top) + 1]?.id ?? null;
  const taken = dividers.some((d) => d.group === top?.group && d.before === next);
  const off = grouping === 'date' || document.body.classList.contains('inbox');
  return ['插入分隔符', () => api('/api/divider/new', { id: top.id }).catch(toast), { disabled: off || !top || taken }];
}

// Rows that move among each other: one group, under the same parent, as the server sorts them.
function peersOf(s) {
  const byId = new Map(sessions.map((x) => [x.id, x]));
  const up = (x) => (x.parent && byId.get(x.parent)?.group === x.group ? x.parent : null);
  return sessions.filter((x) => x.group === s.group && up(x) === up(s));
}

// Otty's Group By, the inbox last.
function groupItems() {
  const inbox = document.body.classList.contains('inbox');
  const by = (g) => () => {
    grouping = g;
    store.set('grouping', g);
    toggleInbox(false);
    render();
  };
  return [
    ['不分组', by('none'), { checked: !inbox && grouping === 'none' }],
    ['按项目', by('project'), { checked: !inbox && grouping === 'project' }],
    ['按日期', by('date'), { checked: !inbox && grouping === 'date' }],
    ['收件箱', () => toggleInbox(true), { checked: inbox }],
  ];
}

// Otty's prefix stands before the title as "<prefix>: <title>"; blank clears it.
async function setPrefix(s) {
  const prefix = await ask({ title: '设置标签页前缀', text: '显示为“<前缀>: <标题>”。留空则清除。', ok: '确定', cancel: '取消', input: { value: s.prefix, placeholder: '例如 dev、prod、server-2' } });
  if (prefix != null) api('/api/prefix', { id: s.id, prefix }).catch(toast);
}

// Otty's 重命名项目, in place on the heading as a row's title is: the name is kept in the core, so every screen
// shows it; blank gives back the folder's. The heading is looked up afresh: the second click of the double one has
// rebuilt the list, and WebKit hands the dblclick to the heading that click replaced.
function renameGroup(g) {
  const name = heads.get(g.name);
  if (!name) return;
  editing = 'group';
  const input = el('input', 'rename');
  input.value = groupLabel(g.name);
  input.placeholder = '留空恢复为文件夹名';
  name.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    editing = null;
    input.replaceWith(name);
    if (save && input.value.trim() !== groupLabel(g.name)) {
      await api('/api/group/name', { id: g.name, name: input.value }).catch(toast);
    }
    structure = '';
    render();
    if (!phone()) view?.term.focus();
  };
  input.onkeydown = (e) => {
    e.stopPropagation();
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  };
  input.onblur = () => finish(true);
  // The heading folds on a click and renames on a double one; neither is the field's.
  input.onclick = input.ondblclick = (e) => e.stopPropagation();
}

// 关闭其他标签页 / 关闭下方标签页, in the group the row shows in. Otty asks first when more than one goes or a
// program still runs in one.
async function closeMany(list, keep) {
  const running = list.filter((x) => x.busy).length;
  if (list.length > 1 || running) {
    const text = running ? `${list.length} 个标签页中有 ${running} 个正在运行进程。关闭它们将终止这些进程。` : `确定要关闭 ${list.length} 个标签页吗？`;
    if (!(await ask({ title: `关闭 ${list.length} 个标签页？`, text, ok: '关闭', cancel: '取消' }))) return;
  }
  const leaving = list.some((x) => x.id === current);
  for (const x of list) await api('/api/close', { id: x.id }).catch(toast);
  if (leaving) select(keep.id);
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const t = el('textarea');
    t.value = text;
    document.body.append(t);
    t.select();
    document.execCommand('copy');
    t.remove();
  }
  toast('已复制');
}

// The id is fetched only when asked for: it never rides along with titles and prompts in the list.
async function copySessionId(id) {
  try {
    const { sessionId } = await api('/api/session-id', { id });
    if (sessionId) copy(sessionId);
  } catch (e) {
    toast(e);
  }
}

async function fork(id) {
  try {
    const r = await api('/api/fork', { id });
    pending = { id: r.id, at: Date.now() };
    select(r.id);
  } catch (e) {
    toast(e);
  }
}

// Otty's drag: rows and dividers move within their group, a helper among its siblings (`peer`: the session that
// started it). A few pixels on, the item as it looks follows the pointer, at most 280pt wide, a line between
// rows shows where it lands, and on release it lands there at once; the server keeps the order, so every screen
// shows the same one. The pointer drives it, not the web view's drag and drop, which the Mac app hands to macOS.
// A project's group moves the same way among the others, picked up by its heading (`handle`).
let dragging = null;
let settling = false; // after a drop, the list keeps its new order until the server's comes back
let settled = null;
const PROJECTS = '\0'; // the flow the projects' groups move in, a name no group has
const flow = new Map(); // group → its rows and dividers in list order, as {id, peer, node}; PROJECTS → the groups
function draggable(node, id, group, peer = '', handle = node) {
  if (!flow.has(group)) flow.set(group, []);
  flow.get(group).push({ id, peer, node });
  handle.onmousedown = (e) => {
    if (e.button !== 0 || e.target.closest('button, input')) return;
    // A row's icons would start the web view's own drag.
    e.preventDefault();
    const move = (ev) => {
      if (!dragging) {
        if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return;
        dragging = lift(handle, id, group, peer, e.clientX, e.clientY);
      }
      follow(ev.clientX, ev.clientY);
    };
    const up = () => {
      removeEventListener('mousemove', move);
      removeEventListener('mouseup', up);
      if (dragging) drop();
    };
    addEventListener('mousemove', move);
    addEventListener('mouseup', up);
  };
}

function lift(node, id, group, peer, x0, y0) {
  hoverCard(null);
  const r = node.getBoundingClientRect();
  const ghost = node.cloneNode(true);
  ghost.classList.add('drag-ghost');
  node.classList.add('dragged');
  Object.assign(ghost.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', transformOrigin: `${x0 - r.left}px ${y0 - r.top}px` });
  const line = el('div', 'drop-line');
  document.body.append(ghost, line);
  document.body.classList.add('list-drag');
  // Otty shrinks a wider item to 280pt and never enlarges one; its divider is as wide as the list, the line inset.
  const divider = node.classList.contains('divider');
  const k = Math.min(1, 280 / (divider ? $('#side').getBoundingClientRect().width : r.width));
  return { id, group, peer, node, ghost, line, x0, y0, k, before: undefined, divider };
}

// The last entry of the item at `i` and the helpers under it.
function tail(all, i, peer) {
  while (all[i + 1] && all[i + 1].peer !== '' && all[i + 1].peer !== peer) i++;
  return i;
}

// The ghost under the pointer, and the line where the item would land: above the first of its peers whose middle
// is below the pointer, else under the last. Off its group (its heading counts), it lands nowhere.
function follow(x, y) {
  const d = dragging;
  d.ghost.style.transform = `translate(${x - d.x0}px, ${y - d.y0}px) scale(${d.k})`;
  const list = $('#list');
  const lr = list.getBoundingClientRect();
  if (y < lr.top + 24) list.scrollTop -= 8;
  else if (y > lr.bottom - 24) list.scrollTop += 8;
  const all = flow.get(d.group);
  const peers = all.filter((x) => x.peer === d.peer && x.id !== d.id);
  const next = peers.find((x) => {
    const r = x.node.getBoundingClientRect();
    return r.top + r.height / 2 > y;
  });
  const inside = y > all[0].node.getBoundingClientRect().top - 26 && y < all.at(-1).node.getBoundingClientRect().bottom + 14;
  d.before = !inside || !peers.length ? undefined : (next?.id ?? null);
  if (d.before === undefined) return void (d.line.style.display = 'none');
  const at = next ? next.node.getBoundingClientRect().top - 2 : all[tail(all, all.indexOf(peers.at(-1)), d.peer)].node.getBoundingClientRect().bottom;
  Object.assign(d.line.style, { left: lr.left + 11.5 + 'px', width: lr.width - 23 + 'px', top: at + 'px', display: '' });
}

function drop() {
  const d = dragging;
  dragging = null;
  d.node.classList.remove('dragged');
  d.ghost.remove();
  d.line.remove();
  document.body.classList.remove('list-drag');
  // The release is no click on the row under it.
  const eat = (e) => e.stopPropagation();
  addEventListener('click', eat, true);
  setTimeout(() => removeEventListener('click', eat, true));
  const all = flow.get(d.group);
  const at = all.findIndex((x) => x.id === d.id);
  const block = all.splice(at, tail(all, at, d.peer) - at + 1);
  const rest = all.slice(at).find((x) => x.peer === d.peer || x.peer === '');
  if (d.before === undefined || d.before === (rest?.peer === d.peer ? rest.id : null)) {
    all.splice(at, 0, ...block);
    return render();
  }
  // Moved here at once, as Otty does; the server's order follows.
  const peers = all.filter((x) => x.peer === d.peer);
  const i = d.before ? all.findIndex((x) => x.id === d.before) : tail(all, all.indexOf(peers.at(-1)), d.peer) + 1;
  all.splice(i, 0, ...block);
  const nodes = block.map((x) => x.node);
  if (i > 0) all[i - 1].node.after(...nodes);
  else all[i + block.length].node.before(...nodes);
  settle(api(d.group === PROJECTS ? '/api/group/move' : d.divider ? '/api/divider/move' : '/api/order', { id: d.id, before: d.before }));
}

async function settle(p) {
  settling = true;
  try {
    await p;
    await new Promise((r) => {
      settled = r;
      setTimeout(r, 800);
    });
  } catch (e) {
    toast(e);
  }
  settling = false;
  settled = null;
  structure = '';
  render();
}

function ago(ms) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return '刚刚';
  if (m < 60) return `${m} 分钟前`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} 小时前` : `${Math.round(h / 24)} 天前`;
}

const FOLDER = '<svg viewBox="0 0 16 16"><path d="M1.8 4.2a1 1 0 0 1 1-1h3.4l1.4 1.5h5.6a1 1 0 0 1 1 1v6.6a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1z"/></svg>';

// What each row is doing in a line or two, read on demand (/api/card), never with the list.
async function cards(ids) {
  try {
    return (await api('/api/card', { ids })).cards || {};
  } catch {
    return {};
  }
}

let hoverTimer = null;
let cardEl = null;
// Otty's card, after a rest on the row: its title, its current command or last reply (a shell: its last
// two lines), and the folder it is in.
function hoverCard(row, id) {
  clearTimeout(hoverTimer);
  cardEl?.remove();
  cardEl = null;
  if (!row) return;
  const timer = (hoverTimer = setTimeout(async () => {
    const s = sessions.find((x) => x.id === id);
    if (!s || menuEl || dragging || editing) return;
    const card = (await cards([id]))[id];
    if (timer !== hoverTimer || !row.isConnected || !row.matches(':hover')) return;
    const c = el('div', 'hovercard');
    c.append(el('div', 'hc-title', s.title));
    for (const l of card?.lines || []) c.append(el('div', 'hc-line', l));
    c.append(dirLine('hc-dir', s));
    document.body.append(c);
    const r = row.getBoundingClientRect();
    const h = c.getBoundingClientRect().height;
    c.style.left = $('#side').getBoundingClientRect().right + 6 + 'px';
    c.style.top = Math.max(8, Math.min(r.top, innerHeight - h - 8)) + 'px';
    cardEl = c;
  }, 1800));
}

function dirLine(cls, s) {
  const d = el('div', cls);
  d.innerHTML = FOLDER;
  d.append(el('span', null, tilde(s.cwd || s.dir || s.root || '')));
  return d;
}

// Otty's tips for the list's own buttons: dark, under the button, its keys as caps (data-tip, data-keys).
let tipFor = null;
let tipTimer = null;
let tipEl = null;
function sideTip(target) {
  clearTimeout(tipTimer);
  tipEl?.remove();
  tipEl = null;
  tipFor = target;
  if (!target) return;
  tipTimer = setTimeout(() => {
    if (tipFor !== target || !target.isConnected) return;
    const t = el('div', 'sbtip');
    t.append(el('span', null, target.dataset.tip));
    for (const k of (target.dataset.keys || '').split(' ').filter(Boolean)) t.append(el('kbd', null, k));
    document.body.append(t);
    const r = target.getBoundingClientRect();
    const w = t.getBoundingClientRect().width;
    t.style.left = Math.max(6, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 6)) + 'px';
    t.style.top = r.bottom + 4 + 'px';
    tipEl = t;
  }, 600);
}
// The title bar holds the list's buttons while the list is hidden.
for (const where of [$('#side'), $('#bar')]) {
  where.addEventListener('mouseover', (e) => {
    const t = e.target.closest('[data-tip]');
    if (t !== tipFor) sideTip(t);
  });
  where.addEventListener('mouseleave', () => sideTip(null));
}
addEventListener('mousedown', () => sideTip(null), true);

/* ── inbox: Otty's bell, what every session is doing ─ */
// The list gives way to the sessions sorted by what they ask of you: the agents you can carry on with,
// then the shells, today's and older ones.
const inboxShut = new Set(store.get('inbox-shut', ['today', 'older']));
const inboxLines = new Map(); // id → card, refreshed while the inbox is open
let inboxPoll = null;
function toggleInbox(open = !document.body.classList.contains('inbox')) {
  document.body.classList.toggle('inbox', open);
  hoverCard(null);
  clearInterval(inboxPoll);
  if (!open) return;
  paintInbox();
  const fetch = async () => {
    const got = await cards(sessions.map((s) => s.id));
    for (const [id, c] of Object.entries(got)) inboxLines.set(id, c);
    paintInbox();
  };
  fetch();
  inboxPoll = setInterval(() => document.body.classList.contains('inbox') && fetch(), 4000);
}

function paintInbox() {
  const box = $('#inbox');
  const today = new Date().setHours(0, 0, 0, 0);
  const latest = (a, b) => (b.attentionAt || b.created || 0) - (a.attentionAt || a.created || 0);
  const carry = sessions.filter((s) => s.agent || s.resumable).sort(latest);
  const rest = sessions.filter((s) => !s.agent && !s.resumable).sort(latest);
  const secs = [
    ['carry', '继续', carry],
    ['today', '今天', rest.filter((s) => (s.created || 0) >= today)],
    ['older', '更早', rest.filter((s) => (s.created || 0) < today)],
  ].filter(([, , list]) => list.length);
  const frag = document.createDocumentFragment();
  frag.append(el('div', 'ib-head', '收件箱'));
  for (const [key, name, list] of secs) {
    const shut = inboxShut.has(key);
    const head = el('div', 'ib-sec' + (shut ? ' shut' : ''));
    head.append(el('span', 'ib-arrow'), el('span', 'ib-name', name), el('span', 'ib-count', String(list.length)));
    head.onclick = () => {
      shut ? inboxShut.delete(key) : inboxShut.add(key);
      store.set('inbox-shut', [...inboxShut]);
      paintInbox();
    };
    frag.append(head);
    if (shut) continue;
    for (const s of list) frag.append(inboxItem(s, key !== 'carry'));
  }
  box.replaceChildren(frag);
}

// Anything that is not an AI gets a filled prompt in the inbox, as in Otty.
const TTY = '<svg viewBox="0 0 16 16" class="tty"><rect x="0.5" y="0.5" width="15" height="15" rx="3.5"/><path d="M4.2 5.6l2.4 2.4-2.4 2.4M8.6 10.6h3.4"/></svg>';

function inboxItem(s, withDir) {
  const it = el('div', 'ib-item' + (s.id === current ? ' active' : ''));
  const top = el('div', 'ib-top');
  const icon = el('span', 'ib-icon');
  const agent = s.agent || s.resumable;
  if (AI_MARK[agent]) icon.append(aiMark(agent));
  else icon.innerHTML = TTY;
  const ind = el('span', 'ind');
  indicator(ind, s);
  top.append(icon, el('span', 'ib-title', s.title), el('span', 'gap'), ind);
  it.append(top);
  const card = inboxLines.get(s.id);
  for (const l of card?.lines || []) {
    // Otty asks for the approval in words when the agent waits on a command.
    it.append(el('div', 'ib-line', s.state === 'blocked' && l.startsWith('$ ') ? '批准：' + l : l));
  }
  if (withDir) it.append(el('div', 'ib-dir', tilde(s.cwd || s.dir || s.root || '')));
  it.onclick = () => (select(s.id), paintInbox());
  return it;
}

/* ── quick switch (⌘⇧O) ──────────────────────────── */
function openSwitch() {
  closeMenu();
  hoverCard(null);
  const dlg = el('div', 'overlay');
  const box = el('div', 'card switch');
  const input = el('input', 'sw-input');
  input.placeholder = '找会话：标题、目录或 AI';
  input.spellcheck = false;
  const list = el('div', 'sw-list');
  box.append(input, list);
  dlg.append(box);
  let picks = [];
  let at = 0;
  const done = (id) => {
    dlg.remove();
    if (id) select(id);
    else if (!phone()) view?.term.focus();
  };
  const paint = () => {
    const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const all = order.map((id) => sessions.find((s) => s.id === id)).filter(Boolean);
    picks = all.filter((s) => {
      const hay = [s.title, groupLabel(s.group), s.agentLabel, tilde(s.dir || '')].join(' ').toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    at = Math.min(at, Math.max(0, picks.length - 1));
    list.replaceChildren(
      ...picks.slice(0, 14).map((s, j) => {
        const r = el('div', 'sw-row' + (j === at ? ' on' : ''));
        const ind = el('span', 'ind');
        indicator(ind, s);
        ind.title = '';
        r.append(el('span', 'title', s.title), ...(AI_MARK[s.agent] ? [aiMark(s.agent)] : []), el('span', 'gap'), el('span', 'sw-group', groupLabel(s.group)), ind);
        r.onmousedown = (e) => (e.preventDefault(), done(s.id));
        return r;
      }),
    );
    if (!picks.length) list.append(el('div', 'hint', '没有匹配的会话'));
  };
  input.oninput = () => ((at = 0), paint());
  input.onkeydown = (e) => {
    e.stopPropagation();
    const n = Math.min(picks.length, 14);
    if (e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n')) at = Math.min(at + 1, n - 1);
    else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p')) at = Math.max(at - 1, 0);
    else if (e.key === 'Enter') return e.preventDefault(), done(picks[at]?.id);
    else if (e.key === 'Escape') return e.preventDefault(), done(null);
    else return;
    e.preventDefault();
    paint();
  };
  // In braces: a handler that returns false cancels the event, and the input inside would not take the click.
  dlg.onmousedown = (e) => {
    if (e.target === dlg) done(null);
  };
  document.body.append(dlg);
  paint();
  input.focus();
}

/* ── closed sessions (⌘Y) ─────────────────────────── */
// The sessions closed here, newest first; typing also searches Claude's and Codex's other conversations.
// A row opens in its folder with its conversation, under the current session as a new one does.
function openHistory() {
  closeMenu();
  hoverCard(null);
  const dlg = el('div', 'overlay');
  const box = el('div', 'card switch');
  const input = el('input', 'sw-input');
  input.placeholder = '找关闭的会话，也搜其他 AI 对话';
  input.spellcheck = false;
  const list = el('div', 'sw-list');
  box.append(input, list);
  dlg.append(box);
  let items = [];
  let at = 0;
  let asked = 0;
  let timer = null;
  const done = async (it) => {
    clearTimeout(timer);
    dlg.remove();
    if (!it) return phone() || view?.term.focus();
    const t = view?.term;
    try {
      const r = await api('/api/history/open', { key: it.key, after: current, cols: t?.cols, rows: t?.rows });
      pending = { id: r.id, at: Date.now() };
      select(r.id);
    } catch (e) {
      toast(e);
    }
  };
  const paint = () => {
    at = Math.min(at, Math.max(0, items.length - 1));
    const rows = [];
    items.forEach((it, j) => {
      if (it.kind === 'other' && items[j - 1]?.kind !== 'other') rows.push(el('div', 'sw-head', '其他 Claude / Codex 对话'));
      const r = el('div', 'sw-row' + (j === at ? ' on' : ''));
      const name = it.title || (it.agent ? `${LABEL[it.agent]} 对话` : 'Shell');
      r.append(el('span', 'title', name), ...(AI_MARK[it.agent] ? [aiMark(it.agent)] : []), el('span', 'gap'), el('span', 'sw-group', `${groupLabel(it.group)} · ${ago(it.at)}`));
      r.title = tilde(it.cwd);
      r.onmousedown = (e) => (e.preventDefault(), done(it));
      rows.push(r);
    });
    list.replaceChildren(...rows);
    if (!items.length) list.append(el('div', 'hint', input.value.trim() ? '没有匹配的会话' : '还没有在 Jo 里关闭过会话'));
    list.querySelector('.sw-row.on')?.scrollIntoView({ block: 'nearest' });
  };
  const load = async () => {
    const n = ++asked;
    try {
      const r = await api('/api/history', { q: input.value.trim() });
      if (n === asked) (items = r.items), paint();
    } catch (e) {
      toast(e);
    }
  };
  input.oninput = () => {
    at = 0;
    clearTimeout(timer);
    timer = setTimeout(load, 150);
  };
  input.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n')) at = Math.min(at + 1, items.length - 1);
    else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p')) at = Math.max(at - 1, 0);
    else if (e.key === 'Enter' && !e.isComposing) return e.preventDefault(), done(items[at]);
    else if (e.key === 'Escape') return e.preventDefault(), done(null);
    else return;
    e.preventDefault();
    paint();
  };
  dlg.onmousedown = (e) => {
    if (e.target === dlg) done(null);
  };
  document.body.append(dlg);
  paint();
  load();
  input.focus();
}

/* ── prompt queue: sent when the agent's turn ends ── */
let queueDlg = null;
function openQueue() {
  const s = sessions.find((x) => x.id === current);
  if (!s?.agent) return toast('这个会话里没有 Agent');
  closeQueue();
  const dlg = el('div', 'overlay');
  const box = el('form', 'card queue');
  const list = el('div', 'q-list');
  const text = el('textarea', 'q-text');
  text.rows = 2;
  text.placeholder = '回车排队，⇧回车换行';
  const btns = el('div', 'row-btns');
  const cancel = el('button', null, '关闭');
  cancel.type = 'button';
  const ok = el('button', 'primary', '排队');
  btns.append(cancel, ok);
  box.append(el('h3', null, `排队发给「${s.title}」`), el('p', 'hint', '这一轮结束后按顺序自动发出；它空闲时立刻发。'), list, text, btns);
  dlg.append(box);
  let editAt = null;
  queueDlg = { id: s.id, dlg, list, text, setEdit: (i) => (editAt = i) };
  const submit = async () => {
    const t = text.value.trim();
    if (!t) return;
    const body = editAt == null ? { id: s.id, text: t } : { id: s.id, edit: editAt, text: t };
    try {
      await api('/api/queue', body);
      text.value = '';
      editAt = null;
      ok.textContent = '排队';
    } catch (e) {
      toast(e);
    }
  };
  box.onsubmit = (e) => (e.preventDefault(), submit());
  text.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      submit();
    } else if (e.key === 'Escape') closeQueue();
  };
  cancel.onclick = closeQueue;
  dlg.onmousedown = (e) => {
    if (e.target === dlg) closeQueue();
  };
  queueDlg.ok = ok;
  document.body.append(dlg);
  paintQueue();
  text.focus();
}
function closeQueue() {
  if (!queueDlg) return;
  queueDlg.dlg.remove();
  queueDlg = null;
  if (!phone()) view?.term.focus();
}
/* ── the input, edited at full size: Ctrl+G in Claude ── */
let editDlg = null;
// Open while `jo edit` waits on the terminal shown; closed once it is done, here or in another window.
function paintEdit() {
  if (editDlg && !edits.has(editDlg.id)) closeEdit();
  if (!editDlg && current && edits.has(current)) openEdit(current);
}
function openEdit(id) {
  const s = sessions.find((x) => x.id === id);
  const dlg = el('div', 'overlay');
  const box = el('form', 'card edit');
  const text = el('textarea', 'q-text');
  text.value = edits.get(id);
  text.spellcheck = false;
  const pics = el('div', 'e-pics');
  const btns = el('div', 'row-btns');
  const cancel = el('button', null, '不改');
  cancel.type = 'button';
  btns.append(el('span', 'hint', '⌘↩ 放回 · Esc 不改'), cancel, el('button', 'primary', '放回输入框'));
  box.append(el('h3', null, `编辑「${s?.title || id}」的输入`), text, pics, btns);
  dlg.append(box);
  // Holds the app's ⌘ keys and the image paste, as a rename does.
  editing = 'edit';
  editDlg = { id, dlg };
  const finish = (t) => {
    closeEdit();
    api('/api/edit/done', { id, text: t }).catch(toast);
  };
  box.onsubmit = (e) => (e.preventDefault(), finish(text.value));
  cancel.onclick = () => finish(null);
  text.onkeydown = (e) => {
    e.stopPropagation();
    if (e.isComposing) return;
    if (e.key === 'Enter' && e.metaKey) (e.preventDefault(), finish(text.value));
    else if (e.key === 'Escape') (e.preventDefault(), finish(null));
  };
  text.oninput = () => paintPics(pics, id, text.value);
  paintPics(pics, id, text.value);
  document.body.append(dlg);
  text.focus();
  text.setSelectionRange(text.value.length, text.value.length);
  text.scrollTop = text.scrollHeight;
}
function closeEdit() {
  if (!editDlg) return;
  editDlg.dlg.remove();
  editDlg = null;
  editing = null;
  structure = '';
  render();
  if (!phone()) view?.term.focus();
}
// The pictures the text names, as far as this window pasted them.
function paintPics(box, id, text) {
  const got = shots.get(id);
  const ns = [...new Set([...text.matchAll(IMAGE_TAG)].map((m) => m[1]))].filter((n) => got?.has(n));
  if (box.dataset.key === ns.join()) return;
  box.dataset.key = ns.join();
  box.replaceChildren(
    ...ns.map((n) => {
      const b = el('button', 'e-pic');
      b.type = 'button';
      b.title = '点开看原图';
      // A file dropped on the Mac app is known by its path alone: nothing to draw, a click still opens it.
      if (got.get(n).url) {
        const img = el('img');
        img.src = got.get(n).url;
        b.append(img);
      }
      b.append(el('span', null, `[Image #${n}]`));
      b.onclick = () => openShot(got.get(n));
      return b;
    }),
  );
}

function paintQueue() {
  const s = sessions.find((x) => x.id === current);
  const q = s?.queue || [];
  // A pill over the terminal (above the composer on a phone) while prompts wait their turn.
  let pill = $('#qpill');
  if (!pill) {
    pill = el('button', null);
    pill.id = 'qpill';
    pill.onclick = openQueue;
  }
  const spot = phone() ? $('#composer') : $('#main');
  if (pill.parentNode !== spot) spot.prepend(pill);
  pill.hidden = !q.length;
  pill.textContent = `排队 ${q.length} 条`;
  const send = $('#say-send');
  if (send) send.textContent = s?.agent && s.state === 'working' ? '排队' : '发送';
  if (!queueDlg) return;
  const qs = sessions.find((x) => x.id === queueDlg.id)?.queue || [];
  queueDlg.list.replaceChildren(
    ...qs.map((t, i) => {
      const r = el('div', 'q-row');
      const body = el('span', 'q-body', t);
      body.title = '点一下改这条';
      body.onclick = () => {
        queueDlg.text.value = t;
        queueDlg.setEdit(i);
        queueDlg.ok.textContent = '改好了';
        queueDlg.text.focus();
      };
      const x = el('button', 'q-x', '✕');
      x.type = 'button';
      x.title = '删掉这条';
      x.onclick = () => api('/api/queue', { id: queueDlg.id, remove: i }).catch(toast);
      r.append(body, x);
      return r;
    }),
  );
}

document.addEventListener(
  'keydown',
  (ev) => {
    if (!ev.metaKey || !ev.shiftKey || ev.ctrlKey || ev.altKey || editing || !$('#new-dlg').hidden) return;
    // Otty's keys for the same things: open quickly, next unread, sidebar, prompt queue.
    const act = { o: openSwitch, u: jump, l: () => toggleSide(), m: openQueue }[ev.key.toLowerCase()];
    if (!act) return;
    ev.preventDefault();
    ev.stopPropagation();
    act();
  },
  true,
);
document.addEventListener(
  'keydown',
  (ev) => {
    if (ev.key === 'Escape' && menuEl) {
      closeMenu();
      ev.preventDefault();
      ev.stopPropagation();
    }
  },
  true,
);
$('#needs').onclick = () => coreUp && jump();
// A link to a session (#s=…, as in the Feishu card) opened while the page already is.
addEventListener('hashchange', () => {
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get('k')) store.set('k', (token = h.get('k')));
  const s = h.get('s');
  history.replaceState(null, '', location.pathname + location.search);
  if (s && sessions.some((x) => x.id === s)) select(s);
  else if (s) wanted = s;
});

/* ── terminal ────────────────────────────────────── */
function fontSize() {
  return store.get(phone() ? 'fontPhone' : 'font', phone() ? 11 : 13);
}

function select(id, { focus = true } = {}) {
  // Shown before it opens: a hidden terminal would attach at a guessed 13 columns and squeeze the program.
  if (phone()) document.body.classList.add('show-term');
  if (current !== id || !view || view.id !== id) {
    current = id;
    store.set('current', id);
    openView(id);
  }
  render();
  reportView();
  rows.get(id)?.scrollIntoView({ block: 'nearest' });
  if (focus && !phone()) view?.term.focus();
  paintEdit();
}

// A desktop keeps the last few terminals it showed, hidden and still attached: going back to one shows it at
// once, without a new grid, renderer and repaint. The others open afresh, as every one does on a phone.
const KEEP = 4;
const kept = new Map(); // id → hidden view, least recently shown first

function openView(id) {
  // Taken out first, so making room for the one stepping aside never closes it.
  const k = kept.get(id);
  kept.delete(id);
  stashView();
  if (k) return showView(k);
  // FitAddon sizes the grid from its parent's CSS height and width, padding included under
  // border-box; an unpadded inner box keeps the last row and the right columns on screen.
  const host = el('div', 'xterm-host');
  $('#term').append(host);
  const term = new Terminal({
    fontFamily: "'JetBrains Mono', 'Jo CJK', 'PingFang SC', 'Hiragino Sans GB', Menlo, monospace",
    fontSize: fontSize(),
    lineHeight: 1.03, // Otty's 17.5pt rows at 13pt
    // Otty's cells are the font's own 7.8pt; xterm rounds a cell down to whole pixels (15 of 15.6 on a Retina
    // screen) unless given one more, and a narrower cell crowds the line.
    letterSpacing: 1,
    fontWeight: 200, // with PingFang Light for CJK: see style.css
    rightClickSelectsWord: false, // Otty leaves the selection as it is and opens its menu
    cursorBlink: false,
    cursorStyle: 'block',
    scrollback: 10000,
    allowProposedApi: true,
    macOptionIsMeta: true,
    macOptionClickForcesSelection: true,
    theme: THEME,
    linkHandler: OSC_LINKS,
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.loadAddon(new Unicode11Addon());
  term.unicode.activeVersion = '11';
  term.registerLinkProvider(textLinks(term, id));
  const search = new SearchAddon();
  term.loadAddon(search);
  term.open(host);
  // A click on a link is the page's alone when it opens one (⌘, or a tap) or while the program reads
  // the mouse: Claude's full-screen view opens a link on any click, in the Mac's default browser.
  // ⌥ still selects text, as xterm lets it over a program that reads the mouse.
  const mine = (e) => linkUnder && e.button === 0 && (e.metaKey || phone() || (!e.altKey && term.modes.mouseTrackingMode !== 'none'));
  host.addEventListener('mousedown', (e) => mine(e) && (e.stopPropagation(), e.preventDefault(), term.focus()), true);
  host.addEventListener('mouseup', (e) => mine(e) && (e.stopPropagation(), linkUnder(e)), true);
  import('/vendor/addon-webgl.mjs')
    .then(({ WebglAddon }) => {
      if (v.closed) return;
      const gl = new WebglAddon();
      gl.onContextLoss(() => gl.dispose());
      gl.onRemoveTextureAtlasCanvas(() => atlasMerged(term, gl));
      term.loadAddon(gl);
    })
    .catch(() => {});
  try {
    fit.fit();
  } catch {}
  const v = { id, host, term, fit, search, ws: null, closed: false, delay: 400, lost: false };
  view = v;
  search.onDidChangeResults((r) => view === v && findCount(r));
  // Hiding a terminal blurs it, and xterm reports that to a program that asked (ESC[O): a closed stream
  // never did, so a hidden one does not either.
  term.onData((d) => (view === v || (d !== '\x1b[O' && d !== '\x1b[I')) && send(v, enc.encode(d)));
  term.onBinary((d) => send(v, Uint8Array.from(d, (c) => c.charCodeAt(0) & 255)));
  // Dragging the window or the sidebar refits the grid on every frame; on a desktop the program hears the
  // size once it settles, and redraws once.
  term.onResize(() => {
    clearTimeout(v.sizeTimer);
    if (phone()) tellSize(v);
    else v.sizeTimer = setTimeout(() => tellSize(v), 50);
  });
  term.attachCustomKeyEventHandler((ev) => keyFilter(ev, v));
  imeShifted(term);
  v.ro = new ResizeObserver(() => {
    cancelAnimationFrame(v.raf);
    v.raf = requestAnimationFrame(() => {
      try {
        if (host.offsetWidth) fit.fit();
      } catch {}
      if (host.offsetWidth && !v.ws && !v.closed) attach(v);
    });
  });
  v.ro.observe(host);
  // The last viewer sets the terminal's size: attach only once the grid has its real size.
  if (host.offsetWidth) attach(v);
}

// A full glyph atlas merges four pages into a new one. addon-webgl 0.19 gives it the index and the version of the
// page merged before it, and the GPU, which sends a page again only on a new version, keeps that old one: from the
// second merge on, cells draw scraps of other glyphs (upstream numbers versions globally, after 0.19). Every terminal
// sharing the atlas hears of a merge, sends all its pages again and redraws what the frame laid out before it.
function atlasMerged(term, gl) {
  for (const t of gl._renderer?._glyphRenderer?.value?._atlasTextures || []) t.version = -1;
  term.refresh(0, term.rows - 1);
}

function attach(v) {
  const { cols, rows } = v.term;
  const ws = new WebSocket(`${wsBase}/term?k=${encodeURIComponent(token)}&id=${encodeURIComponent(v.id)}&cols=${cols}&rows=${rows}&history=3000`);
  ws.binaryType = 'arraybuffer';
  v.ws = ws;
  ws.onmessage = (e) => {
    if (typeof e.data !== 'string') return v.term.write(ios ? textDot(new Uint8Array(e.data)) : new Uint8Array(e.data));
    const m = JSON.parse(e.data);
    if (m.t === 'attached') {
      v.delay = 400;
      v.lost = false;
      v.term.reset();
      ws.send(JSON.stringify({ t: 'focus', on: view === v && active() }));
      // A refit while the socket was connecting went nowhere; the program gets the grid as it is now.
      if (v.term.cols !== cols || v.term.rows !== rows) ws.send(JSON.stringify({ t: 'resize', cols: v.term.cols, rows: v.term.rows }));
      banner();
    } else if (m.t === 'closed') v.reason = m.reason;
  };
  ws.onclose = () => {
    // A hidden terminal that lost its stream opens afresh when shown.
    if (kept.get(v.id) === v) return dropKept(v);
    if (view !== v || v.closed) return;
    v.lost = true;
    banner();
    // Kept terminals come back with a new shell; the session list says when it is live again.
    setTimeout(() => view === v && !v.closed && sessions.some((s) => s.id === v.id) && attach(v), v.delay);
    v.delay = Math.min(v.delay * 2, 5000);
  };
}

// iOS has no text glyph for ⏺ (U+23FA, before every Claude message) and draws a blue emoji two cells
// wide over the next one; ● (U+25CF) looks the same as text. Both are three bytes in UTF-8.
const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function textDot(b) {
  for (let i = b.indexOf(0xe2); i >= 0 && i + 2 < b.length; i = b.indexOf(0xe2, i + 1)) {
    if (b[i + 1] === 0x8f && b[i + 2] === 0xba) (b[i + 1] = 0x97), (b[i + 2] = 0x8f);
  }
  return b;
}

function send(v, bytes) {
  if (v.ws?.readyState === 1) v.ws.send(bytes);
}

function tellSize(v) {
  clearTimeout(v.sizeTimer);
  if (v.ws?.readyState === 1) v.ws.send(JSON.stringify({ t: 'resize', cols: v.term.cols, rows: v.term.rows }));
}

function closeView() {
  if (!view) return;
  dispose(view);
  view = null;
  linkTip(null);
  $('#find').hidden = true;
}

function dispose(v) {
  v.closed = true;
  clearTimeout(v.sizeTimer);
  v.ws?.close();
  v.ro?.disconnect();
  v.term.dispose();
  v.host.remove();
}

function dropKept(v) {
  kept.delete(v.id);
  dispose(v);
}

// The shown terminal steps aside: hidden on a desktop while its session and stream last, closed otherwise.
// Its program hears nothing, as when the stream closed. Beyond KEEP, the one shown longest ago closes.
function stashView() {
  const v = view;
  if (!v) return;
  if (phone() || v.lost || !sessions.some((s) => s.id === v.id)) return closeView();
  view = null;
  linkTip(null);
  $('#find').hidden = true;
  v.search.clearDecorations();
  clearTimeout(v.sizeTimer);
  v.host.hidden = true;
  kept.set(v.id, v);
  for (const old of kept.values()) if (kept.size >= KEEP) dropKept(old);
}

// Back in front, its size is the one that counts again, as a fresh attach's would be; select() focuses it.
function showView(v) {
  view = v;
  v.host.hidden = false;
  if (v.term.options.fontSize !== fontSize()) v.term.options.fontSize = fontSize();
  try {
    v.fit.fit();
  } catch {}
  // Nothing may have changed while it was hidden: draw it again rather than trust the canvas kept its picture.
  v.term.refresh(0, v.term.rows - 1);
  tellSize(v);
}

function keyFilter(ev, v) {
  if (ev.type !== 'keydown') return true;
  // Shift+Enter is a new line, not a submit: Meta+Enter for Claude, Ctrl+J for the others.
  if (ev.key === 'Enter' && ev.shiftKey && !ev.metaKey && !ev.ctrlKey && !ev.altKey) {
    const s = sessions.find((x) => x.id === v.id);
    send(v, enc.encode(s?.agent === 'claude' ? '\x1b\r' : '\n'));
    ev.preventDefault();
    return false;
  }
  // Mac line editing, as Terminal and Otty send it: ⌘←/⌘→ to the line's ends, ⌘⌫/⌘⌦ delete to them,
  // ⌥←/⌥→ by word.
  const only = (m) => !ev.shiftKey && !ev.ctrlKey && ev.metaKey === (m === 'meta') && ev.altKey === (m === 'alt');
  const line = only('meta')
    ? { ArrowLeft: '\x01', ArrowRight: '\x05', Backspace: '\x15', Delete: '\x0b' }[ev.key]
    : only('alt') && { ArrowLeft: '\x1bb', ArrowRight: '\x1bf' }[ev.key];
  if (line) {
    send(v, enc.encode(line));
    ev.preventDefault();
    return false;
  }
  return true;
}

// In WebKit (Jo.app, Safari) a Chinese IME commits a shifted ？, A or ( before that key's own keydown. xterm 6.0 drops
// text that comes while it thinks a key is down, and any keydown since the last keyup counts: Shift, the key before
// still held when typing fast, one whose keyup went to another window or field. The first press types nothing.
// Upstream stops counting Shift, Ctrl and Alt (xtermjs/xterm.js#6200, after 6.0), not the others. The text is xterm's
// to send only while it reads its textarea for it, in the turn of a keydown the IME took (229) or of a composition's
// end; what else it drops is sent here. Its own flags tell: it stops the keydowns it handles before they reach us.
function imeShifted(term) {
  let reading = false;
  const read = () => {
    reading = true;
    setTimeout(() => (reading = false));
  };
  const ta = term.textarea;
  ta.addEventListener('keydown', (e) => e.keyCode === 229 && read());
  ta.addEventListener('compositionend', read);
  ta.addEventListener('input', (e) => {
    const core = term._core;
    if (e.data && e.inputType === 'insertText' && e.composed && core._keyDownSeen && !core._keyPressHandled && !reading) term.input(e.data);
  });
}

/* ── links: ⌘-click an address or a file ─────────── */
// OSC 8 links as the program sent them; only live output has them, the repaint on attach drops them.
const OSC_LINKS = {
  activate: (e, uri) => openLink(e, uri),
  hover: (e, uri) => linkTip(e, uri, (ev) => openLink(ev, uri)),
  leave: () => linkTip(null),
  allowNonHttpProtocols: !!mac, // file:// goes to the Mac shell
};

// On a desktop only ⌘-click opens, so the click that focuses the terminal never does (as in Otty).
function openLink(e, uri) {
  if (!phone() && !e.metaKey) return;
  if (/^https?:\/\//i.test(uri)) window.open(uri, '_blank', 'noopener');
  else if (mac && uri.startsWith('file://')) native({ open: { path: decodeURIComponent(new URL(uri).pathname) } });
}

// The same terminal as text, one character per cell: what links.js reads.
function rowOf(term, y) {
  const buf = term.buffer.active;
  const line = buf.getLine(y);
  if (!line) return null;
  const c = buf.getNullCell();
  let text = '';
  for (let x = 0; x < term.cols; x++) {
    const ch = line.getCell(x, c) ? c.getChars() : '';
    text += c.getWidth() === 0 ? TAIL : ch.length === 1 ? ch : ch ? '\ufffd' : ' ';
  }
  return { text, wrapped: line.isWrapped };
}

// Addresses (and, in the Mac app, files) in plain text, whole even where a table or a wrap split them.
function textLinks(term, id) {
  const link = (y, at, label, activate) => ({
    range: { start: { x: at.start + 1, y }, end: { x: at.end + 1, y } },
    text: label,
    activate,
    hover: (e) => linkTip(e, label, activate),
    leave: () => linkTip(null),
  });
  return {
    provideLinks(y, done) {
      const get = (i) => rowOf(term, i - 1);
      const urls = urlsAt(get, y);
      const links = urls.map((u) => link(y, u, u.url, (e) => openLink(e, u.url)));
      const got = shots.get(id);
      for (const m of got ? get(y)?.text.matchAll(IMAGE_TAG) || [] : []) {
        const shot = got.get(m[1]);
        if (shot) links.push(link(y, { start: m.index, end: m.index + m[0].length - 1 }, tilde(shot.path), (e) => (e.metaKey || phone()) && openShot(shot)));
      }
      if (!mac) return done(links.length ? links : undefined);
      const s = sessions.find((x) => x.id === id);
      const dir = s?.cwd || s?.dir;
      const free = (p) => !urls.some((u) => u.start <= p.end && p.start <= u.end);
      const found = [...spacedPathsAt(get, y), ...pathsAt(get, y), ...pathsAt(get, y, { paragraph: true })]
        .map((p) => ({ ...p, path: resolvePath(p.path, dir) }))
        .filter((p) => p.path && free(p));
      onDisk(found.map((p) => p.path)).then((ok) => {
        for (const p of longestFirst(found.filter((_, i) => ok[i]))) {
          links.push(link(y, p, tilde(p.path), (e) => e.metaKey && native({ open: { path: p.path } })));
        }
        done(links.length ? links : undefined);
      });
    },
  };
}

// Which paths are files, asked of the server and remembered a few seconds: a row is asked again on
// every hover. When it cannot say, every path counts, as before.
const disk = new Map(); // path → { ok, at }
async function onDisk(paths) {
  const now = Date.now();
  const ask = [...new Set(paths.filter((p) => !(disk.get(p)?.at > now - 10000)))];
  if (ask.length) {
    try {
      const { exists } = await api('/api/exists', { paths: ask });
      ask.forEach((p, i) => disk.set(p, { ok: exists[i], at: now }));
    } catch {
      return paths.map(() => true);
    }
  }
  return paths.map((p) => disk.get(p)?.ok ?? true);
}

// The whole address under the pointer, at the terminal's bottom left as a browser shows one.
let linkUnder = null; // how to open the link under the pointer
function linkTip(e, text, open) {
  linkUnder = e ? open : null;
  const tip = $('#tip');
  if (!e || phone()) return (tip.hidden = true);
  tip.replaceChildren(el('span', 'k', '⌘ 点击打开'), el('span', null, text));
  const box = $('#term').getBoundingClientRect();
  tip.classList.toggle('right', e.clientX < box.left + box.width / 2 && e.clientY > box.bottom - 90);
  tip.hidden = false;
}

// Files dropped on the Mac app arrive here as their own paths, already quoted for a shell.
window.joPaste = (text, x, y) => {
  if (!view || (x != null && !document.elementFromPoint(x, y)?.closest('#main'))) return;
  const before = imageTags(view.term);
  view.term.paste(text);
  view.term.focus();
  const pics = droppedImages(text).map((path) => ({ path }));
  if (pics.length) learnShots(view, pics, before);
};

// The terminal's own menu, as in Otty: what the keys do, in place of WebKit's menu for a web page.
function termMenu(e) {
  const t = view?.term;
  if (!t || phone()) return;
  menu(e, [
    ['复制', () => copy(t.getSelection()), { key: '⌘C', disabled: !t.hasSelection() }],
    ['粘贴', () => paste(), { key: '⌘V' }],
    '-',
    ['全选', () => t.selectAll()],
    ['查找…', () => openFind(), { key: '⌘F' }],
  ]);
}
$('#term').addEventListener('contextmenu', termMenu);

async function paste() {
  view?.term.focus();
  // The Mac app pastes the way ⌘V does, an image too; a browser can only be asked for text.
  if (mac) return native({ paste: true });
  try {
    view?.term.paste(await navigator.clipboard.readText());
  } catch {
    toast('浏览器没允许读剪贴板，请用 ⌘V');
  }
}

/* ── find ────────────────────────────────────────── */
// A warm wash for every match, the current one outlined in the theme's amber.
const FIND = { matchBackground: '#eee4c8', activeMatchBackground: '#e6c58f', activeMatchBorder: '#a65b24', matchOverviewRuler: '#bebab0', activeMatchColorOverviewRuler: '#a65b24' };
function openFind() {
  if (!view) return;
  $('#find').hidden = false;
  $('#find-text').focus();
  $('#find-text').select();
  if ($('#find-text').value) findStep(0);
}
function findStep(d) {
  if (!view) return;
  if ($('#find').hidden) return openFind();
  const q = $('#find-text').value;
  if (!q) {
    view.search.clearDecorations();
    $('#find-count').textContent = '';
    return;
  }
  const opt = { decorations: FIND, incremental: d === 0 };
  if (d < 0) view.search.findPrevious(q, opt);
  else view.search.findNext(q, opt);
}
function findCount({ resultIndex, resultCount }) {
  const total = resultCount >= 1000 ? '1000+' : resultCount;
  $('#find-count').textContent = !resultCount ? '无结果' : resultIndex < 0 ? `共 ${total} 个` : `第 ${resultIndex + 1}/共 ${total} 个`;
}
function closeFind() {
  $('#find').hidden = true;
  view?.search.clearDecorations();
  view?.term.focus();
}
$('#find-text').oninput = () => findStep(0);
$('#find-text').onkeydown = (e) => {
  if (e.isComposing) return;
  if (e.key === 'Enter') findStep(e.shiftKey ? -1 : 1);
  else if (e.key === 'Escape') closeFind();
  else return;
  e.preventDefault();
};
$('#find-prev').onclick = () => findStep(-1);
$('#find-next').onclick = () => findStep(1);
$('#find-close').onclick = closeFind;

/* ── banner ──────────────────────────────────────── */
function banner() {
  const b = $('#banner');
  const s = sessions.find((x) => x.id === current);
  b.replaceChildren();
  let text = '';
  let action = null;
  if (!coreUp) {
    text = 'Jo 的终端服务没在运行，会话都在它那里';
    action = ['启动', () => api('/api/core/start', {}).catch(toast)];
  } else if (s?.recovering) text = '终端正在恢复，新的 shell 马上就好';
  else if (s?.resumable) {
    const label = LABEL[s.resumable];
    if (autoResume) text = `正在恢复上次的 ${label} 会话…`;
    else {
      text = `上次的 ${label} 会话已中断`;
      action = ['恢复', () => resume(s.id)];
    }
  } else if (view?.lost && s) text = '连接断了，正在重连…';
  b.hidden = !text;
  if (!text) return;
  b.append(el('span', null, text));
  if (action) {
    const btn = el('button', null, action[0]);
    btn.onclick = action[1];
    b.append(btn);
  }
}

let toastTimer = null;
function toast(err) {
  const b = $('#banner');
  b.hidden = false;
  b.replaceChildren(el('span', null, String(err?.message || err)));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(banner, 3500);
}

/* ── actions ─────────────────────────────────────── */
// A new session goes right under the current one when they share a group, as Otty's after-current does.
async function create({ cwd, cmd = '', after = current } = {}) {
  const t = view?.term;
  try {
    const r = await api('/api/new', { cwd, cmd, after, cols: t?.cols, rows: t?.rows });
    pending = { id: r.id, at: Date.now() };
    select(r.id);
  } catch (e) {
    toast(e);
  }
}

function currentDir() {
  const s = sessions.find((x) => x.id === current);
  return s?.cwd || s?.dir || s?.root || '~';
}

// ⇧⌘T: the row closed last comes back in its folder, with its name and its conversation.
async function reopen() {
  const t = view?.term;
  try {
    const r = await api('/api/reopen', { cols: t?.cols, rows: t?.rows });
    pending = { id: r.id, at: Date.now() };
    select(r.id);
  } catch (e) {
    toast(e);
  }
}

// Otty asks before closing a tab whose program still runs (Close Tab?): the system alert in the Mac app, the same
// question drawn in the page elsewhere. Return closes, Esc keeps; a second ⌘W while it is up does nothing more.
// With `input` {value, placeholder} it asks for a line instead (设置前缀): its text, or null for 取消.
const CLOSE_ASK = { title: '关闭会话？', text: '终端里还有程序在运行。关闭会话会结束这个程序。', ok: '关闭', cancel: '取消' };
const nativeAsk = window.webkit?.messageHandlers?.joAsk;
let asking = false;
async function ask(q = CLOSE_ASK) {
  const no = q.input ? null : false;
  if (asking) return no;
  asking = true;
  closeMenu();
  hoverCard(null);
  try {
    if (!nativeAsk) return await askInPage(q);
    const answer = await nativeAsk.postMessage(q).catch(() => no);
    return q.input ? (typeof answer === 'string' ? answer : null) : Boolean(answer);
  } finally {
    asking = false;
    if (!phone()) view?.term.focus();
  }
}

function askInPage({ title, text, ok, cancel, input: line }) {
  return new Promise((done) => {
    const dlg = el('div', 'overlay');
    const box = el('div', 'card ask');
    const icon = el('img', 'ask-icon');
    icon.src = '/icon.png';
    icon.alt = '';
    const btns = el('div', 'ask-btns');
    const no = el('button', null, cancel);
    const yes = el('button', 'primary', ok);
    no.type = yes.type = 'button';
    btns.append(no, yes);
    const field = line && Object.assign(el('input', 'ask-line'), { value: line.value || '', placeholder: line.placeholder || '' });
    box.append(icon, el('h3', null, title), el('p', null, text), ...(field ? [field] : []), btns);
    dlg.append(box);
    const finish = (yes) => {
      dlg.remove();
      document.removeEventListener('keydown', key, true);
      done(field ? (yes ? field.value : null) : yes);
    };
    const key = (e) => {
      if (e.key !== 'Escape' && e.key !== 'Enter') return;
      e.preventDefault();
      e.stopPropagation();
      finish(e.key === 'Enter');
    };
    document.addEventListener('keydown', key, true);
    no.onclick = () => finish(false);
    yes.onclick = () => finish(true);
    dlg.onmousedown = (e) => {
      if (e.target === dlg) finish(false);
    };
    document.body.append(dlg);
    (field || yes).focus();
    field?.select();
  });
}

async function closeCurrent(id = current) {
  const s = sessions.find((x) => x.id === id);
  if (!s) return;
  if (s.busy && !(await ask())) return;
  const next = id !== current || neighbor(s.id) === s.id ? null : neighbor(s.id);
  try {
    await api('/api/close', { id: s.id });
    if (next && next !== s.id) select(next);
  } catch (e) {
    toast(e);
  }
}

async function resume(id) {
  try {
    await api('/api/resume', { id });
  } catch (e) {
    toast(e);
  }
}

function rename(id) {
  const row = rows.get(id);
  const s = sessions.find((x) => x.id === id);
  if (!row || !s) return;
  editing = id;
  const t = row.querySelector('.title');
  const input = el('input', 'rename');
  input.value = s.bare;
  input.placeholder = '留空恢复自动标题';
  t.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    editing = null;
    input.replaceWith(t);
    if (save && input.value.trim() !== s.bare) {
      await api('/api/title', { id, title: input.value }).catch(toast);
    }
    structure = '';
    render();
    if (!phone()) view?.term.focus();
  };
  input.onkeydown = (e) => {
    e.stopPropagation();
    // The Enter that picks an IME's candidate isn't the field's; WebKit sends it after compositionend, as 229.
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  };
  input.onblur = () => finish(true);
  input.onclick = (e) => e.stopPropagation();
}

function jump() {
  const list = order.map((id) => sessions.find((s) => s.id === id)).filter(Boolean);
  const pick = list.find((s) => s.state === 'blocked' && !s.cleared && s.id !== current) || list.find((s) => s.unread && s.id !== current);
  if (pick) select(pick.id);
}

function step(d) {
  if (!order.length) return;
  const i = order.indexOf(current);
  select(order[(i + d + order.length) % order.length]);
}

function setFont(n) {
  const k = phone() ? 'fontPhone' : 'font';
  const size = n === 0 ? (phone() ? 11 : 13) : Math.max(9, Math.min(22, fontSize() + n));
  store.set(k, size);
  if (view) {
    view.term.options.fontSize = size;
    view.fit.fit();
  }
}

/* ── new-session dialog ──────────────────────────── */
async function openNew(dir) {
  const dlg = $('#new-dlg');
  $('#new-cwd').value = tilde(dir || currentDir());
  $('#new-cmd').value = '';
  for (const b of $('#new-chips').children) b.classList.toggle('on', b.dataset.cmd === '');
  dlg.hidden = false;
  $('#new-cmd').focus();
  try {
    const { dirs } = await api('/api/dirs');
    $('#new-dirs').replaceChildren(...dirs.map((d) => Object.assign(el('option'), { value: tilde(d) })));
  } catch {}
}
let home = '';
function tilde(p) {
  return home && p && (p === home || p.startsWith(home + '/')) ? '~' + p.slice(home.length) : p;
}
$('#new-chips').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  $('#new-cmd').value = b.dataset.cmd;
  for (const x of $('#new-chips').children) x.classList.toggle('on', x === b);
  $('#new-cmd').focus();
};
$('#new-cmd').oninput = () => {
  for (const b of $('#new-chips').children) b.classList.toggle('on', b.dataset.cmd === $('#new-cmd').value.trim());
};
$('#new-form').onsubmit = (e) => {
  e.preventDefault();
  $('#new-dlg').hidden = true;
  create({ cwd: $('#new-cwd').value.trim(), cmd: $('#new-cmd').value.trim() });
};
$('#new-cancel').onclick = () => ($('#new-dlg').hidden = true);
$('#new-history').onclick = () => (($('#new-dlg').hidden = true), openHistory());
// In braces: returning false from it would cancel every click inside, the 打开 button's submit among them.
$('#new-dlg').onclick = (e) => {
  if (e.target === $('#new-dlg')) $('#new-dlg').hidden = true;
};
$('#btn-new').onclick = () => openNew();
$('#t-new').onclick = () => create({ cwd: currentDir() });
// Otty's ⌄ beside + drops a list of what a new tab can run; here a shell or an AI in the current folder, and
// the dialog (⌘N) for another folder or command. Its list ends as Otty's does: a divider under the current tab,
// and every divider gone at once.
$('#t-more').onclick = (e) => {
  const b = e.currentTarget;
  if (menuEl?.opener === b) return closeMenu();
  const r = b.getBoundingClientRect();
  const at = { clientX: r.left, clientY: r.bottom + 4, preventDefault() {}, stopPropagation() {} };
  const run = (cmd) => () => create({ cwd: currentDir(), cmd });
  const clear = () => api('/api/dividers/clear', {}).catch(toast);
  menu(at, [
    ['Shell', run(''), { key: '⌘T', icon: Object.assign(el('span', 'ai'), { innerHTML: TTY }) }],
    ...['claude', 'codex', 'agy', 'trae', 'doubao'].map((a) => [LABEL[a], run(RUN[a] || a), { icon: Object.assign(aiMark(a), { alt: '', title: '' }) }]),
    '-',
    ['其他目录或命令…', () => openNew(), { key: '⌘N' }],
    ['最近关闭的会话…', () => openHistory(), { key: '⌘Y' }],
    '-',
    insertDivider(sessions.find((x) => x.id === current)),
    ['移除所有分隔符', clear, { disabled: grouping === 'date' || document.body.classList.contains('inbox') || !dividers.length }],
  ]);
  menuEl.opener = b;
};
$('#t-phone').onclick = () => $('#btn-phone').click();
$('#btn-inbox').onclick = () => toggleInbox();
$('#t-bell').onclick = () => toggleInbox();
// Hiding the list keeps its buttons: they move to the title bar over the terminal, so the list can come back.
function toggleSide(hide = !document.body.classList.contains('noside')) {
  document.body.classList.toggle('noside', hide);
  (hide ? $('#bar') : $('#side > .drag')).append($('#tools'));
  sideTip(null);
  postStrips();
}
$('#t-side').onclick = () => toggleSide();

/* ── phone pairing ───────────────────────────────── */
$('#btn-phone').onclick = async () => {
  const body = $('#phone-body');
  body.replaceChildren(el('p', 'hint', '读取中…'));
  $('#phone-dlg').hidden = false;
  try {
    const p = await api('/api/pair');
    body.replaceChildren();
    if (!p.urls.length) {
      body.innerHTML =
        '<p class="hint">手机访问还没开。在 Mac 终端里运行：</p>' +
        '<p class="hint"><code>jo remote tailscale</code>　经 Tailscale（推荐，已加密）<br>' +
        '<code>jo remote lan</code>　同一局域网，HTTPS 自签证书</p>' +
        '<p class="hint">或者用 Persona：它的手机 App 选“Herdr App”引擎，就能看到这里的全部会话。</p>';
      return;
    }
    const qr = el('div', 'qr');
    qr.innerHTML = p.qr;
    const urls = el('div', 'urls');
    urls.textContent = p.urls.map((u) => u.url).join('\n');
    urls.style.whiteSpace = 'pre-line';
    body.append(qr, urls);
    if (p.urls[0].url.startsWith('https')) {
      body.append(
        Object.assign(el('p', 'hint'), {
          innerHTML: `第一次用：先在手机上打开 <code>${p.urls[0].url}/jo.crt</code> 安装证书，再到 设置 › 通用 › 关于本机 › 证书信任设置 打开对它的信任，然后扫码。`,
        }),
      );
    }
  } catch (e) {
    body.replaceChildren(el('p', 'hint', e.message));
  }
};
$('#phone-close').onclick = () => ($('#phone-dlg').hidden = true);

/* ── login ───────────────────────────────────────── */
function showLogin() {
  $('#login-dlg').hidden = false;
  $('#login-token').focus();
}
$('#login-form').onsubmit = (e) => {
  e.preventDefault();
  token = $('#login-token').value.trim();
  store.set('k', token);
  location.reload();
};

/* ── keys ────────────────────────────────────────── */
document.addEventListener(
  'keydown',
  (ev) => {
    if (ev.key === 'Escape') {
      for (const d of ['#new-dlg', '#phone-dlg']) if (!$(d).hidden) return ($(d).hidden = true), view?.term.focus();
    }
    if (!ev.metaKey || ev.ctrlKey || editing || !$('#new-dlg').hidden) return;
    const k = ev.key.toLowerCase();
    const act = {
      t: () => (ev.shiftKey ? reopen() : create({ cwd: currentDir() })),
      n: () => openNew(),
      w: () => closeCurrent(),
      // Otty's ⌘J opens its quick select; the jump to the next session that needs you stays on ⇧⌘U.
      j: () => openSwitch(),
      y: () => openHistory(),
      r: () => current && rename(current),
      '\\': () => toggleSide(),
      '=': () => setFont(1),
      '+': () => setFont(1),
      '-': () => setFont(-1),
      0: () => setFont(0),
      '[': () => ev.shiftKey && step(-1),
      ']': () => ev.shiftKey && step(1),
      '{': () => step(-1),
      '}': () => step(1),
      // ⌘↑ / ⌘↓ only move the view; the program gets no key.
      arrowup: () => (ev.altKey ? step(-1) : view?.term.scrollToTop()),
      arrowdown: () => (ev.altKey ? step(1) : view?.term.scrollToBottom()),
      f: () => openFind(),
      g: () => findStep(ev.shiftKey ? -1 : 1),
      k: () => view?.term.clear(),
    }[k];
    if (/^[1-9]$/.test(k) && !ev.shiftKey && !ev.altKey) {
      const id = order[Number(k) - 1];
      if (id) select(id);
    } else if (act) act();
    else return;
    ev.preventDefault();
    ev.stopPropagation();
  },
  true,
);
document.addEventListener('keydown', (ev) => {
  if (ev.ctrlKey && ev.key === 'Tab') {
    step(ev.shiftKey ? -1 : 1);
    ev.preventDefault();
  }
}, true);

/* ── images: paste or drop a file, get its path typed in ── */
// Claude shows a pasted picture as [Image #N] and holds it in memory until it is sent. Which file an N is
// is known only to the window that pasted it: the new N on screen right after the paste.
const IMAGE_TAG = /\[Image #(\d+)\]/g;
const shots = new Map(); // terminal id → Map(N → {path, url})
function imageTags(term) {
  const out = new Set();
  const top = term.buffer.active.viewportY;
  for (let y = top; y < top + term.rows; y++) for (const m of rowOf(term, y)?.text.matchAll(IMAGE_TAG) || []) out.add(m[1]);
  return out;
}
function pasteFiles(files, paths) {
  const v = view;
  const before = imageTags(v.term);
  v.term.paste(paths.join(' ') + ' ');
  const pics = files.map((f, i) => ({ path: paths[i], f })).filter((x) => x.f.type.startsWith('image/'));
  if (pics.length) learnShots(v, pics, before);
}
async function learnShots(v, pics, before) {
  for (let i = 0; i < 14 && !v.closed; i++) {
    await new Promise((r) => setTimeout(r, 150));
    const fresh = [...imageTags(v.term)].filter((n) => !before.has(n)).sort((a, b) => a - b);
    if (fresh.length < pics.length) continue;
    // More new tags than pictures: an older one scrolled into view, and which is which is a guess.
    if (fresh.length > pics.length) return;
    if (!shots.has(v.id)) shots.set(v.id, new Map());
    const got = shots.get(v.id);
    fresh.forEach((n, j) => {
      if (got.get(n)?.url) URL.revokeObjectURL(got.get(n).url);
      got.set(n, { path: pics[j].path, url: pics[j].f && URL.createObjectURL(pics[j].f) });
    });
    return;
  }
}
function openShot(shot) {
  if (mac) native({ open: { path: shot.path } });
  else window.open(shot.url, '_blank', 'noopener');
}
async function upload(file) {
  const ext = (file.name.split('.').pop() || file.type.split('/')[1] || 'png').toLowerCase();
  const { path } = await api(`/api/upload?ext=${encodeURIComponent(ext)}`, file);
  return path;
}
document.addEventListener(
  'paste',
  async (ev) => {
    if (!view || editing || !$('#new-dlg').hidden) return;
    const files = [...(ev.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (!files.length) return;
    ev.preventDefault();
    ev.stopPropagation();
    try {
      const paths = [];
      for (const f of files) paths.push(await upload(f));
      pasteFiles(files, paths);
    } catch (e) {
      toast(e);
    }
  },
  true,
);
$('#main').addEventListener('dragover', (e) => e.preventDefault());
$('#main').addEventListener('drop', async (e) => {
  e.preventDefault();
  if (!view) return;
  try {
    const files = [...e.dataTransfer.files];
    const paths = [];
    for (const f of files) paths.push(await upload(f));
    if (paths.length) pasteFiles(files, paths);
  } catch (err) {
    toast(err);
  }
});

/* ── phone: back, keys, composer ─────────────────── */
$('#btn-back').onclick = () => {
  document.body.classList.remove('show-term');
  closeView();
  current = null;
  render();
  reportView();
};
// What answering an agent takes comes first, on screen without scrolling.
const KEYS = [
  ['esc', '\x1b'], ['1', '1'], ['2', '2'], ['3', '3'], ['↵', '\r'], ['↑', 'A'], ['↓', 'B'], ['^C', '\x03'],
  ['tab', '\t'], ['⇧tab', '\x1b[Z'], ['←', 'D'], ['→', 'C'], ['y', 'y'], ['n', 'n'], ['图片', 'file'],
];
for (const [label, seq] of KEYS) {
  const b = el('button', null, label);
  b.onclick = (e) => {
    e.preventDefault();
    if (!view) return;
    if (seq === 'file') return $('#say-file').click();
    // Arrows follow the program's cursor-key mode.
    const out = 'ABCD'.includes(seq) && seq.length === 1 ? (view.term.modes.applicationCursorKeysMode ? '\x1bO' : '\x1b[') + seq : seq;
    send(view, enc.encode(out));
  };
  b.onmousedown = (e) => e.preventDefault();
  $('#keys').append(b);
}
const say = $('#say-text');
const grow = () => {
  say.style.height = 'auto';
  say.style.height = Math.min(say.scrollHeight, window.innerHeight * 0.3) + 'px';
};
say.oninput = grow;
$('#say-send').onmousedown = (e) => e.preventDefault();
$('#say-send').onclick = async () => {
  if (!view) return;
  const text = say.value;
  const s = sessions.find((x) => x.id === current);
  // While the agent works, a message waits for its turn to end instead of cutting into it.
  if (text.trim() && s?.agent && s.state === 'working') {
    try {
      await api('/api/queue', { id: s.id, text });
      say.value = '';
      grow();
    } catch (e) {
      toast(e);
    }
    return;
  }
  if (text) {
    const body = view.term.modes.bracketedPasteMode ? `\x1b[200~${text}\x1b[201~` : text;
    send(view, enc.encode(body));
    setTimeout(() => view && send(view, enc.encode('\r')), 40);
  } else send(view, enc.encode('\r'));
  say.value = '';
  grow();
};
$('#say-file').onchange = async (e) => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const p = await upload(f);
    say.value = (say.value ? say.value.replace(/\s*$/, ' ') : '') + p + ' ';
    grow();
    say.focus();
  } catch (err) {
    toast(err);
  }
};
// iOS keeps the layout viewport when the keyboard opens; size the app to what is visible.
if (window.visualViewport) {
  const fitVV = () => {
    document.getElementById('app').style.height = phone() ? `${window.visualViewport.height}px` : '';
    window.scrollTo(0, 0);
  };
  window.visualViewport.addEventListener('resize', fitVV);
  fitVV();
}

/* ── sidebar width, window chrome ────────────────── */
const root = document.documentElement;
root.style.setProperty('--side', store.get('side', mac || innerWidth >= 1200 ? 406 : 320) + 'px');
$('#split').onmousedown = (e) => {
  e.preventDefault();
  const move = (m) => {
    const w = Math.max(200, Math.min(640, m.clientX));
    root.style.setProperty('--side', w + 'px');
    store.set('side', w);
  };
  const up = () => {
    removeEventListener('mousemove', move);
    removeEventListener('mouseup', up);
  };
  addEventListener('mousemove', move);
  addEventListener('mouseup', up);
};
// The Mac shell moves the window from these empty strips (in CSS pixels, top-left origin).
function postStrips() {
  if (!mac) return;
  // The title bar over the terminal moves the window too, as Otty's does.
  // The hover bar takes clicks, so a strip it sits in stops at its edges, in the list or in the title bar.
  const t = $('#tools').getBoundingClientRect();
  const strips = [...document.querySelectorAll('.drag, #bar')]
    .filter((d) => d.getBoundingClientRect().width)
    .flatMap((d) => {
      const r = d.getBoundingClientRect();
      if (!t.width || t.bottom <= r.top || t.top >= r.bottom || t.right <= r.left || t.left >= r.right) return [[r.left, r.top, r.width, r.height]];
      return [[r.left, r.top, t.left - r.left, r.height], [t.right, r.top, r.right - t.right, r.height]];
    })
    .filter(([, , w, h]) => w > 0 && h > 0);
  native({ strips });
}
new ResizeObserver(postStrips).observe(document.body);
new ResizeObserver(postStrips).observe($('#side'));
addEventListener('focus', () => {
  reportView();
  // Back to the window with nothing else focused: typing goes to the terminal, as in Otty.
  if (!phone() && !editing && document.activeElement === document.body) view?.term.focus();
});
addEventListener('blur', reportView);
document.addEventListener('visibilitychange', reportView);
// herdr-core sizes a terminal to whichever viewer last sent it anything. Back to a Mac window that kept its focus, or
// to a phone page left open, no focus event comes and the program stays at the other's width: the pointer moving, a
// click or a tap, or a scroll that moves no pointer takes the size back. Sending the size it already has redraws nothing.
let claimedAt = 0;
function claimSize(e) {
  // A drag (the sidebar, a selection) is still settling the grid; its size goes out when it settles.
  if ((e.type === 'pointermove' && e.buttons) || !view || !active() || Date.now() - claimedAt < 1000) return;
  claimedAt = Date.now();
  tellSize(view);
}
for (const type of ['pointermove', 'pointerdown', 'wheel']) addEventListener(type, claimSize, { capture: true, passive: true });

/* ── start ───────────────────────────────────────── */
async function start() {
  if (!token) return showLogin();
  // xterm measures the cell once, at weight 400 whatever weight it draws in; measuring a fallback font (PingFang's
  // wide W) gives the program too few columns. A glyph drawn before its face loads stays in the atlas in the
  // fallback font, so the italic one (Claude's recap) loads here too.
  const faces = ['400 13px "JetBrains Mono"', '200 13px "JetBrains Mono"', '700 13px "JetBrains Mono"', 'italic 400 13px "JetBrains Mono"', '200 13px "Jo CJK"', '700 13px "Jo CJK"'];
  await Promise.all(faces.map((f) => document.fonts.load(f, f.includes('CJK') ? '中' : 'W'))).catch(() => {});
  try {
    const st = await api('/api/state');
    sessions = st.sessions;
    dividers = st.dividers || [];
    names = new Map((st.names || []).map((n) => [n.group, n.name]));
    coreUp = st.core;
    autoResume = st.autoResume;
    home = st.home || '';
    onSessions();
  } catch {
    return;
  }
  connectState();
}
start();
