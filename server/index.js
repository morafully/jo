// jod: serves the web app, relays terminal streams and keeps the session list.
// Everything long-lived (programs, screens, labels) is in herdr-core; this process can restart freely.
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { WebSocketServer } from 'ws';
import QRCode from 'qrcode';
import { Hc } from './hc.js';
import { Sessions, L } from './sessions.js';
import { Notifier } from './notify.js';
import { Queue } from './queue.js';
import { Awake } from './awake.js';
import { Edits } from './edits.js';
import { History } from './history.js';
import { resumeLine } from './agents.js';
import { loadConfig, claudeDirs, startCore, lanAddresses } from './config.js';
import { ensureCert, CERT } from './tls.js';
import { link } from './relay.js';
import { ChatFeed } from './chat.js';
import { Assets } from './assets.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB = path.join(ROOT, 'web');
const NM = path.join(ROOT, 'node_modules');
export const VENDOR = {
  'xterm.mjs': '@xterm/xterm/lib/xterm.mjs',
  'xterm.css': '@xterm/xterm/css/xterm.css',
  'addon-fit.mjs': '@xterm/addon-fit/lib/addon-fit.mjs',
  'addon-unicode11.mjs': '@xterm/addon-unicode11/lib/addon-unicode11.mjs',
  'addon-search.mjs': '@xterm/addon-search/lib/addon-search.mjs',
  'addon-webgl.mjs': '@xterm/addon-webgl/lib/addon-webgl.mjs',
  'jbm-200.woff2': '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-200-normal.woff2',
  'jbm-400.woff2': '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2',
  'jbm-700.woff2': '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2',
  'jbm-400-italic.woff2': '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-italic.woff2',
};
const assets = new Assets(WEB, Object.fromEntries(Object.entries(VENDOR).map(([n, rel]) => [n, path.join(NM, rel)])));
// Jo's terminals edit in the window that shows them: Ctrl+G in Claude, a commit message in a shell.
const EDITOR = `${path.join(ROOT, 'bin', 'jo.js')} edit`;
// What the viewer looks like, so programs that ask (Claude's light/dark check) get Jo Light's colors.
const DISPLAY = { bg: '#fbfaf6', fg: '#1d1c1a', cursor: '#1d1c1a' };
// Rows closed lately, newest last, for ⇧⌘T: in memory only, as a title or a shell's output can say what
// the work is. The output touches disk only for the moment the reopened shell takes to print it.
const closed = [];

const log = (...a) => console.log(new Date().toISOString(), ...a);
// The iPhone app (ios/) carries the page itself, so its requests come from this origin and cross over to jod.
const APP_ORIGIN = 'jo://app';

export async function main() {
  const config = loadConfig();
  config.claudeDirs = claudeDirs();
  config.exec = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', timeout: 3000 });
  const hc = new Hc({ socket: process.env.HC_SOCKET || undefined });

  try {
    await hc.call('server.status', {}, { timeout: 3000 });
  } catch (e) {
    if (e.kind !== 'not_running') throw e;
    log('starting herdr-core');
    await startCore(config.hc);
  }

  const sessions = new Sessions({ hc, config, log });
  sessions.start();
  const remote = remoteUrls(config);
  new Notifier({ sessions, config, log, openUrl: (id) => (remote[0] ? `${remote[0].url}/#s=${encodeURIComponent(id)}` : null) });
  const queue = new Queue({ hc, sessions, log });
  const awake = new Awake({ sessions, config, log });
  const edits = new Edits();
  const history = new History({ hc, sessions, config, log });

  const handler = (req, res) => cors(req, res) || route(req, res, { config, hc, sessions, remote, queue, awake, edits, history }).catch((e) => {
    log('http', req.method, req.url, e.message);
    if (!res.headersSent) json(res, 500, { error: e.message, kind: e.kind });
  });
  const servers = [];
  // A phone's connection stays open between requests for two minutes, not Node's five seconds: through the relay a new
  // one costs a TLS handshake, the relay's call to this Mac and the Mac's own connection to the relay.
  const keep = (srv) => Object.assign(srv, { keepAliveTimeout: 120_000, headersTimeout: 125_000 });
  const local = keep(http.createServer(handler));
  local.listen(config.port, '127.0.0.1', () => log(`listening on http://127.0.0.1:${config.port}`));
  servers.push(local);
  const where = remoteListen(config);
  if (where) {
    const srv = keep(where.tls ? https.createServer(ensureCert(), handler) : http.createServer(handler));
    srv.listen(where.port, where.host, () => log(`listening on ${where.tls ? 'https' : 'http'}://${where.host}:${where.port}`));
    servers.push(srv);
  }
  // Off the LAN, as Persona does: dial out to the relay on the dev box (jo relay).
  // The relay's connections reach the loopback port like this Mac's own; it names them by their ports.
  const relayed = new Set();
  if (config.relay?.host) link({ ...config.relay, ca: fs.readFileSync(CERT) }, config.port, log, relayed);

  const wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 });
  // Off this Mac (through the relay, on the LAN) the sockets are compressed: terminal output shrinks to a fifth or less, and the
  // history a session opens with to a fraction. Keystrokes and their echoes are under the threshold and go as they are;
  // on this Mac compressing would buy nothing.
  const far = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024, perMessageDeflate: { zlibDeflateOptions: { level: 3 }, threshold: 256 } });
  for (const srv of servers) {
    srv.on('upgrade', (req, sock, head) => {
      const url = new URL(req.url, 'http://x');
      if (!authed(config, url.searchParams.get('k')) || !originOk(req)) {
        sock.end('HTTP/1.1 401 Unauthorized\r\n\r\n');
        return;
      }
      (near(req, srv === local, relayed) ? wss : far).handleUpgrade(req, sock, head, (ws) => {
        if (url.pathname === '/ws') stateSocket(ws, sessions, edits);
        else if (url.pathname === '/term') termSocket(ws, url, hc);
        else ws.close();
      });
    });
  }

  const stop = () => {
    sessions.stop();
    for (const s of servers) s.close();
    process.exit(0);
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

function remoteListen(config) {
  if (config.bind === 'local') return null;
  // IPv6 as well: a phone often resolves the .local name to the Mac's IPv6 link-local address only.
  if (config.bind === 'lan') return { host: '::', port: config.port + 1, tls: true };
  if (config.bind === 'tailscale') {
    const ts = lanAddresses().find((a) => a.tailscale);
    if (!ts) {
      log('bind=tailscale but no Tailscale address; remote access is off');
      return null;
    }
    return { host: ts.address, port: config.port, tls: false };
  }
  return { host: config.bind, port: config.port + 1, tls: true };
}

// The relay first: it is there wherever the phone is (with the company VPN), as Persona's hub is; the Mac's own
// addresses change with its network. The QR code, the app's pairing and the reminder cards take the first.
function remoteUrls(config) {
  const relay = config.relay?.host ? [{ label: '中继', url: `https://${config.relay.host}:${config.relay.port}` }] : [];
  const where = remoteListen(config);
  if (!where) return relay;
  const scheme = where.tls ? 'https' : 'http';
  if (where.host !== '::') return [...relay, { label: config.bind, url: `${scheme}://${where.host}:${where.port}` }];
  let host = os.hostname();
  try {
    host = execFileSync('scutil', ['--get', 'LocalHostName'], { encoding: 'utf8' }).trim() + '.local';
  } catch {}
  return [
    ...relay,
    ...lanAddresses().map((a) => ({ label: a.name, url: `${scheme}://${a.address}:${where.port}` })),
    { label: 'Bonjour', url: `${scheme}://${host}:${where.port}` },
  ];
}

// A page on this Mac: it reached the loopback port by a loopback name, and not through this Mac's end of the relay. The
// dev box's Jo (jo box) has the relay's connections at its loopback port too, under the relay's name.
export function near(req, onLocal, relayed = new Set()) {
  return onLocal && !relayed.has(req.socket.remotePort) && /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(req.headers.host || '');
}

function authed(config, token) {
  const a = Buffer.from(String(token || ''));
  const b = Buffer.from(config.token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Browsers send Origin on cross-site requests; a page on another site must not drive the terminals.
export function originOk(req) {
  const o = req.headers.origin;
  if (!o || o === APP_ORIGIN) return true;
  try {
    return new URL(o).host === req.headers.host;
  } catch {
    return false;
  }
}

// The app's page may read what jod answers; its preflight (the token goes in a header) is answered here, true when done.
export function cors(req, res) {
  if (req.headers.origin !== APP_ORIGIN) return false;
  res.setHeader('access-control-allow-origin', APP_ORIGIN);
  if (req.method !== 'OPTIONS') return false;
  res.writeHead(204, { 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST', 'access-control-max-age': '86400' });
  res.end();
  return true;
}

// An answer over a kilobyte goes gzipped to a client that takes it: the session list is tens of kilobytes, and a phone
// on a weak network waits on every byte.
export function json(res, code, body) {
  let data = Buffer.from(JSON.stringify(body));
  const head = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
  if (data.length > 1024 && /\bgzip\b/.test(res.req?.headers['accept-encoding'] || '')) {
    data = zlib.gzipSync(data);
    Object.assign(head, { 'content-encoding': 'gzip', vary: 'accept-encoding' });
  }
  res.writeHead(code, { ...head, 'content-length': data.length });
  res.end(data);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let n = 0;
    req.on('data', (c) => {
      n += c.length;
      if (n > limit) {
        reject(Object.assign(new Error('too large'), { kind: 'too_large' }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function expand(p) {
  if (!p) return os.homedir();
  return p === '~' ? os.homedir() : p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p;
}

async function route(req, res, ctx) {
  const { config, hc, sessions } = ctx;
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;

  if (req.method === 'GET' && !p.startsWith('/api/')) {
    if (!assets.send(req, res, p === '/jo.crt' ? CERT : assets.resolve(p), url.searchParams.get('v'))) json(res, 404, { error: 'not found' });
    return;
  }

  const token = (req.headers.authorization || '').replace(/^Bearer /, '');
  if (!authed(config, token) || !originOk(req)) return json(res, 401, { error: 'unauthorized' });

  if (req.method === 'GET' && p === '/api/state') {
    return json(res, 200, { sessions: sessions.list(), dividers: sessions.placedDividers(), names: sessions.names, core: sessions.connected, host: os.hostname(), remote: ctx.remote, autoResume: config.autoResume, home: os.homedir(), awake: { on: config.awake, active: ctx.awake.active } });
  }
  if (req.method === 'GET' && p === '/api/dirs') return json(res, 200, { dirs: dirs(config, sessions) });
  if (req.method === 'GET' && p === '/api/pair') {
    const list = ctx.remote.map((r) => ({ ...r, link: `${r.url}/#k=${config.token}` }));
    const qr = list[0] ? await QRCode.toString(list[0].link, { type: 'svg', margin: 1, color: { dark: '#1d1c1a', light: '#fbfaf6' } }) : null;
    return json(res, 200, { urls: list, qr, bind: config.bind });
  }
  if (req.method !== 'POST') return json(res, 404, { error: 'not found' });

  if (p === '/api/upload') {
    const body = await readBody(req, 30 * 1024 * 1024);
    const ext = (url.searchParams.get('ext') || 'png').replace(/[^a-z0-9]/gi, '').slice(0, 5) || 'png';
    fs.mkdirSync(config.pasteDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    const file = path.join(config.pasteDir, `image-${stamp}-${crypto.randomBytes(3).toString('hex')}.${ext}`);
    fs.writeFileSync(file, body);
    return json(res, 200, { path: file });
  }

  const body = JSON.parse((await readBody(req, 1024 * 1024)).toString('utf8') || '{}');
  if (p === '/api/core/start') {
    await startCore(config.hc);
    return json(res, 200, { ok: true });
  }
  if (p === '/api/new') {
    const cwd = expand(body.cwd);
    if (!fs.existsSync(cwd)) return json(res, 400, { error: `没有这个目录：${body.cwd}` });
    // `after`: start right under that session when it is in the same group (Otty's new-tab-position =
    // after-current, and a fork from `cfork`); else first in the group.
    const order = body.after ? await sessions.orderBelow(String(body.after), cwd) : null;
    return json(res, 200, { id: await runSession(ctx, { cwd, cmd: body.cmd, order, size: body }) });
  }
  // Which of the paths a terminal row may hold are files, so a name with a space links whole.
  if (p === '/api/exists') {
    const paths = Array.isArray(body.paths) ? body.paths.slice(0, 50).map(String) : [];
    return json(res, 200, { exists: paths.map((x) => x.startsWith('/') || x.startsWith('~/') ? fs.existsSync(expand(x)) : false) });
  }
  if (p === '/api/card') {
    const ids = Array.isArray(body.ids) ? body.ids.slice(0, 100).map(String) : [];
    const cards = {};
    await Promise.all(ids.map(async (x) => (cards[x] = await sessions.card(x))));
    return json(res, 200, { cards });
  }
  // What an agent's dialog offers, for a phone's 待处理 to answer without opening the session (web/ask.js).
  if (p === '/api/ask') {
    const ids = Array.isArray(body.ids) ? body.ids.slice(0, 50).map(String) : [];
    const asks = {};
    await Promise.all(ids.map(async (x) => (asks[x] = await sessions.ask(x))));
    return json(res, 200, { asks });
  }
  if (p === '/api/reopen') {
    const c = closed.pop();
    if (!c) return json(res, 400, { error: '没有刚关闭的会话' });
    let cmd = c.line;
    if (c.text) {
      const dir = path.join(path.dirname(config.pasteDir), 'reopen');
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const file = path.join(dir, `${crypto.randomBytes(6).toString('hex')}.txt`);
      // Text only: a control sequence in old output must not act again (a title, the clipboard).
      fs.writeFileSync(file, c.text.replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '').trimEnd() + '\n', { mode: 0o600 });
      cmd = `cat '${file}'; rm -f '${file}'`;
    }
    const rid = await runSession(ctx, { cwd: fs.existsSync(c.cwd) ? c.cwd : os.homedir(), cmd, order: c.order, size: body });
    if (c.title) await hc.call('terminal.label', { terminal: rid, labels: { [L.title]: c.title } });
    ctx.history.forget(c).catch((e) => log(`history: ${e.message}`));
    return json(res, 200, { id: rid });
  }
  // 最近关闭的会话…: the list for a query, and one of its rows opened again in its folder.
  if (p === '/api/history') return json(res, 200, { items: await ctx.history.list(String(body.q || '')) });
  if (p === '/api/history/open') {
    const e = await ctx.history.take(String(body.key || ''));
    if (!e) return json(res, 400, { error: '这一项已经不在了，重新打开列表再试' });
    if (!fs.existsSync(e.cwd)) return json(res, 400, { error: `没有这个目录：${e.cwd}` });
    const cmd = e.agent ? resumeLine(e.agent, e.sid, e.flags) : '';
    const order = body.after ? await sessions.orderBelow(String(body.after), e.cwd) : null;
    return json(res, 200, { id: await runSession(ctx, { cwd: e.cwd, cmd, order, size: body }) });
  }
  // 移除所有分隔符.
  if (p === '/api/dividers/clear') {
    await sessions.setDivider(null);
    return json(res, 200, { ok: true });
  }
  const id = String(body.id || '');
  if (!id) return json(res, 400, { error: 'id required' });
  if (p === '/api/fork') {
    const f = sessions.forkOf(id);
    if (!f) return json(res, 400, { error: '不是 Agent 会话，或者不知道它的会话 id' });
    return json(res, 200, { id: await runSession(ctx, { cwd: f.cwd, cmd: f.line, order: await sessions.orderBelow(id), size: body }) });
  }
  if (p === '/api/order') {
    const error = await sessions.move(id, body.before ? String(body.before) : null);
    return json(res, error ? 400 : 200, error ? { error } : { ok: true });
  }
  // A divider under a row (id: the row), moved before a row or divider of its group (null: to its end), given
  // words or taken away (id: the divider).
  if (p === '/api/divider/new' || p === '/api/divider/move') {
    const error = p.endsWith('/new') ? await sessions.insertDivider(id) : await sessions.moveDivider(id, body.before ? String(body.before) : null);
    return json(res, error ? 400 : 200, error ? { error } : { ok: true });
  }
  // A project's group moved before another group (id: its name; null: to the end).
  if (p === '/api/group/move') {
    const error = await sessions.moveGroup(id, body.before ? String(body.before) : null);
    return json(res, error ? 400 : 200, error ? { error } : { ok: true });
  }
  // A project's group renamed on its heading (id: its name); a blank name gives back its folder's.
  if (p === '/api/group/name') {
    const error = await sessions.nameGroup(id, String(body.name || '').trim().slice(0, 100));
    return json(res, error ? 400 : 200, error ? { error } : { ok: true });
  }
  if (p === '/api/divider') {
    await sessions.setDivider(id, body.off ? null : String(body.text || '').trim().slice(0, 100));
    return json(res, 200, { ok: true });
  }
  if (p === '/api/unseen') {
    await hc.call('terminal.label', { terminal: id, labels: { [L.unread]: '1' } });
    return json(res, 200, { ok: true });
  }
  // Otty's 标记标签页: processing or failed stays until cleared or the agent's state changes after it; clearing ends
  // an unread mark too, as a look does, and puts the agent's own state away until its next news.
  if (p === '/api/mark') {
    const mark = ['processing', 'failed'].includes(body.mark) ? body.mark : '';
    const now = String(Date.now());
    await hc.call('terminal.label', { terminal: id, labels: { [L.mark]: mark, ...(mark ? { [L.marked]: now } : { [L.cleared]: now }) } });
    if (!mark) sessions.markSeen(id);
    return json(res, 200, { ok: true });
  }
  if (p === '/api/prefix') {
    await hc.call('terminal.label', { terminal: id, labels: { [L.prefix]: String(body.prefix || '').trim().slice(0, 40) } });
    return json(res, 200, { ok: true });
  }
  if (p === '/api/session-id') return json(res, 200, { sessionId: sessions.sessionId(id) });
  if (p === '/api/title') {
    await hc.call('terminal.label', { terminal: id, labels: { [L.title]: String(body.title || '').trim().slice(0, 200) } });
    return json(res, 200, { ok: true });
  }
  if (p === '/api/close') {
    const c = sessions.closedOf(id);
    // A shell has no conversation to resume, so its output comes back as text; an agent redraws its own.
    if (c && !c.line) c.text = await hc.call('terminal.read', { terminal: id, lines: 5000 }, { timeout: 3000 }).then((r) => r.text, () => '');
    if (c) {
      c.at = Date.now();
      closed.splice(0, closed.push(c) - 10);
      const { agent, sid, flags, cwd, at } = c;
      ctx.history.record({ agent, sid, flags, cwd, at }).catch((e) => log(`history: ${e.message}`));
    }
    try {
      await hc.call('terminal.kill', { terminal: id }, { timeout: 8000 });
    } catch (e) {
      if (e.kind !== 'not_found' && e.kind !== 'finished') throw e;
    }
    await hc.call('terminal.rm', { terminal: id }).catch(() => {});
    return json(res, 200, { ok: true });
  }
  if (p === '/api/resume') return json(res, 200, { ok: await sessions.resume(id, { manual: true }) });
  if (p === '/api/answer') {
    const r = await sessions.answer(id, Number(body.k), String(body.key || ''));
    return json(res, r.error ? 409 : 200, r);
  }
  if (p === '/api/queue') {
    const r = await ctx.queue.change(id, body);
    return json(res, r.error ? 400 : 200, r);
  }
  if (p === '/api/seen') {
    sessions.markSeen(id);
    return json(res, 200, { ok: true });
  }
  // From `jo edit`, answered when the window is done: only a window in front showing this terminal
  // takes it; else the command opens vi there, as before.
  if (p === '/api/edit') {
    if (!sessions.watched(id)) return json(res, 200, { fallback: true });
    const e = ctx.edits.start(id, String(body.text ?? ''));
    res.on('close', () => ctx.edits.end(id, null, e));
    const text = await e.done;
    return json(res, 200, text == null ? { cancel: true } : { text });
  }
  if (p === '/api/edit/done') {
    const ok = ctx.edits.end(id, typeof body.text === 'string' ? body.text : null);
    return json(res, ok ? 200 : 400, ok ? { ok } : { error: '编辑已经结束' });
  }
  return json(res, 404, { error: 'not found' });
}

// A new Jo terminal. A command runs in an interactive login shell (so aliases like `cc` work), which
// stays when it exits.
async function runSession({ hc, sessions }, { cwd, cmd, order, size }) {
  const shell = process.env.SHELL || '/bin/zsh';
  const line = String(cmd || '').trim();
  const argv = line ? [shell, '-l', '-i', '-c', `${line}; exec ${shell} -l -i`] : [];
  const labels = { [L.mine]: '1', ...(order != null ? { [L.order]: String(order) } : {}) };
  const sz = size?.cols > 0 && size?.rows > 0 ? { cols: size.cols, rows: size.rows } : undefined;
  const r = await hc.call('terminal.run', { argv, cwd, keep: true, no_parent: true, labels, display: DISPLAY, size: sz, env: { EDITOR, VISUAL: EDITOR } });
  await sessions.arrived(r.address);
  return r.address;
}

function dirs(config, sessions) {
  const seen = new Set();
  const out = [];
  const add = (d) => {
    if (d && !seen.has(d) && fs.existsSync(d)) {
      seen.add(d);
      out.push(d);
    }
  };
  for (const s of sessions.list()) add(s.root);
  try {
    for (const e of fs.readdirSync(config.projectsDir, { withFileTypes: true })) {
      if (e.isDirectory() && !e.name.startsWith('.')) add(path.join(config.projectsDir, e.name));
    }
  } catch {}
  add(os.homedir());
  return out;
}

function stateSocket(ws, sessions, edits) {
  const send = (m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
  // What this jod answers that an older one does not: a ping (web/app.js revive).
  send({ t: 'hello', ping: true });
  send({ t: 'sessions', list: sessions.list(), dividers: sessions.placedDividers(), names: sessions.names, core: sessions.connected });
  send({ t: 'edits', list: edits.list() });
  const onChange = (list, dividers, names) => send({ t: 'sessions', list, dividers, names, core: sessions.connected });
  const onCore = (up) => send({ t: 'core', up });
  const onEdits = (list) => send({ t: 'edits', list });
  sessions.on('change', onChange);
  sessions.on('core', onCore);
  edits.on('change', onEdits);
  const ping = setInterval(() => ws.readyState === 1 && ws.ping(), 25000);
  // A phone's conversation view (server/chat.js) rides this socket: opening a session costs no new connection.
  const chat = new ChatFeed(send, sessions);
  ws.on('message', (data) => {
    let m;
    try {
      m = JSON.parse(data.toString('utf8'));
    } catch {
      return;
    }
    if (m.t === 'ping') send({ t: 'pong' });
    else if (m.t === 'view') sessions.setViewer(ws, m.id || null, Boolean(m.active));
    else if (m.t === 'chat' && !m.id) chat.close();
    else if (m.t === 'chat') m.before !== undefined ? chat.older(m.id, m.before, m.n) : chat.open(m.id, m.n);
    else if (m.t === 'chat-steps') chat.steps(m.id, m.at, m.end);
  });
  ws.on('close', () => {
    clearInterval(ping);
    chat.close();
    sessions.off('change', onChange);
    sessions.off('core', onCore);
    edits.off('change', onEdits);
    sessions.setViewer(ws, null);
  });
}

async function termSocket(ws, url, hc) {
  // A phone opens its next terminal's socket ahead (web/app.js warm) and names the terminal in its first message; until
  // then a word every 15 s tells the page the socket still works.
  if (!url.searchParams.get('id')) {
    const idle = setInterval(() => ws.readyState === 1 && ws.send(JSON.stringify({ t: 'idle' })), 15000);
    ws.on('close', () => clearInterval(idle));
    ws.once('message', (data, binary) => {
      clearInterval(idle);
      let m = null;
      try {
        m = binary ? null : JSON.parse(data.toString('utf8'));
      } catch {}
      if (m?.t !== 'attach' || !m.id) return ws.close();
      const named = new URL(url);
      for (const k of ['id', 'cols', 'rows', 'history', 'observe']) if (m[k] != null) named.searchParams.set(k, String(m[k]));
      termSocket(ws, named, hc);
    });
    return;
  }
  const id = url.searchParams.get('id');
  const cols = Math.max(2, Math.min(1000, Number(url.searchParams.get('cols')) || 80));
  const rows = Math.max(2, Math.min(500, Number(url.searchParams.get('rows')) || 24));
  const observe = url.searchParams.get('observe') === '1';
  const history = Math.max(0, Math.min(10000, Number(url.searchParams.get('history')) || 0));
  const ctl = (m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
  let stream;
  try {
    stream = await hc.attach({ terminal: id, cols, rows, observe, history, display: DISPLAY });
  } catch (e) {
    ctl({ t: 'closed', reason: { reason: e.kind || 'error', message: e.message } });
    return ws.close();
  }
  if (ws.readyState !== 1) return stream.close();
  // Credit flows back only as the browser drains, so a slow phone gets a repaint instead of a backlog.
  let owed = 0;
  let timer = null;
  const settle = () => {
    timer = null;
    if (ws.readyState !== 1) return;
    if (ws.bufferedAmount > 512 * 1024) timer = setTimeout(settle, 30);
    else if (owed) {
      stream.credit(owed);
      owed = 0;
    }
  };
  stream.on('data', (buf) => {
    if (ws.readyState !== 1) return;
    ws.send(buf, { binary: true });
    owed += buf.length;
    if (!timer) settle();
  });
  stream.on('resize', (sz) => ctl({ t: 'size', ...sz }));
  stream.on('close', (reason) => {
    ctl({ t: 'closed', reason });
    ws.close();
  });
  ctl({ t: 'attached', terminal: stream.info.terminal?.address });
  stream.start();
  ws.on('message', (data, binary) => {
    if (binary) return stream.write(Buffer.from(data));
    let m;
    try {
      m = JSON.parse(data.toString('utf8'));
    } catch {
      return;
    }
    if (m.t === 'resize' && m.cols > 1 && m.rows > 1) stream.resize(Math.min(1000, m.cols), Math.min(500, m.rows));
    else if (m.t === 'focus') stream.focus(Boolean(m.on));
  });
  ws.on('close', () => {
    clearTimeout(timer);
    stream.close();
  });
}
