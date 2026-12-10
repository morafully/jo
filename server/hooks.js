// Agent hooks: Claude Code and Codex report what they are doing into their terminal's `jo.hook`
// label. Labels live in the core, so the desktop, the phone and Persona read one record and jod
// stays stateless. A hook runs on every tool call of every session, in Jo or not: the entry tests
// $HC_TERMINAL_ID in the shell and puts `jo hook` in the background, and `jo hook` swallows every
// error and gives up within a second, so it never holds an agent up or breaks it. Only states, tool
// names, counts and ids go into the label, never a prompt or a reply.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Hc, socketPath } from './hc.js';
import { AGENTS, decodeHook } from './agents.js';

export const HOOK_LABEL = 'jo.hook';
// Marks Jo's entries in an agent's settings, so uninstall removes those and nothing else.
export const MARK = '#jo-hook';

// The tools that stop and wait for you.
const WAITING = { AskUserQuestion: 'question', ExitPlanMode: 'plan' };
const MAX_TASKS = 200;

// What an event does to the record. `prev` is the same agent's last record; facts that outlive an event
// (todo counts, the transcript) carry over while the session id stays. undefined: not ours; null: clear.
export function nextRecord(agent, event, p = {}, prev = null, at = Date.now()) {
  // Codex names a thread with a side thread of its own, in the same process and firing the same hooks
  // under another session id; side threads keep no transcript.
  if (agent === 'codex' && !p.transcript_path) return undefined;
  const same = prev && prev.sid === (p.session_id || prev.sid) ? prev : null;
  const r = {
    agent,
    sid: String(p.session_id || same?.sid || ''),
    state: 'working',
    at,
    tool: '',
    bg: 0,
    why: '',
    todo: same?.todo || null,
    tasks: same?.tasks || null,
    transcript: String(p.transcript_path || same?.transcript || ''),
  };
  switch (event) {
    case 'SessionStart':
      r.state = 'idle';
      break;
    case 'UserPromptSubmit':
      break;
    case 'PreToolUse':
      if (WAITING[p.tool_name]) Object.assign(r, { state: 'blocked', why: WAITING[p.tool_name] });
      else r.tool = String(p.tool_name || '').slice(0, 40);
      break;
    case 'PostToolUse':
      todos(r, p);
      break;
    case 'PermissionRequest':
      Object.assign(r, { state: 'blocked', why: 'permission' });
      break;
    case 'Stop':
      // Claude lists what it left running; the turn is not over for you until they end (their
      // notification starts a turn of its own).
      r.bg = (Array.isArray(p.background_tasks) ? p.background_tasks : []).filter((t) => t?.status === 'running').length;
      r.state = r.bg ? 'working' : 'done';
      break;
    case 'StopFailure':
      Object.assign(r, { state: 'error', why: /^[a-z_]{1,40}$/.test(p.error) ? p.error : 'unknown' });
      break;
    case 'Interrupt':
      // Codex: Esc aborted the turn.
      r.state = 'idle';
      break;
    case 'SessionEnd':
      return null;
    default:
      return undefined;
  }
  return r;
}

// Todo progress as counts. TodoWrite sends the whole list; TaskCreate and TaskUpdate one task at a time,
// so their ids and states are kept (never their subjects).
function todos(r, p) {
  const input = p.tool_input || {};
  if (p.tool_name === 'TodoWrite' && Array.isArray(input.todos)) {
    r.todo = [input.todos.filter((t) => t?.status === 'completed').length, input.todos.length];
    r.tasks = null;
    return;
  }
  if (p.tool_name !== 'TaskCreate' && p.tool_name !== 'TaskUpdate') return;
  const tasks = { ...(r.tasks || {}) };
  if (p.tool_name === 'TaskCreate') {
    const res = p.tool_response;
    const id = res?.task?.id ?? res?.id ?? res?.taskId ?? String(typeof res === 'string' ? res : '').match(/#(\d+)/)?.[1];
    if (id != null) tasks[String(id)] = 'pending';
  } else if (input.taskId != null && input.status) {
    if (input.status === 'deleted') delete tasks[String(input.taskId)];
    else tasks[String(input.taskId)] = String(input.status);
  }
  const ids = Object.keys(tasks).slice(-MAX_TASKS);
  r.tasks = ids.length ? Object.fromEntries(ids.map((k) => [k, tasks[k]])) : null;
  r.todo = ids.length ? [ids.filter((k) => tasks[k] === 'completed').length, ids.length] : null;
}

// The hook's agent is the terminal's foreground program, or the child of a wrapper in front of it
// (claude-sg, Codex's node launcher). A `claude -p` that the agent runs itself is neither.
export function speaksFor(fg, pid, agent, parentOf = ppid) {
  if (!fg || !pid) return false;
  if (fg.pid === pid) return true;
  const front = path.basename(String(fg.argv?.[0] || fg.name || '')).replace(/^-/, '');
  return !AGENTS[agent].bin.test(front) && parentOf(pid) === fg.pid;
}

function ppid(pid) {
  try {
    return Number(execFileSync('ps', ['-o', 'ppid=', '-p', String(pid)], { encoding: 'utf8', timeout: 500 }).trim());
  } catch {
    return 0;
  }
}

// `jo hook <agent> <event> <agent pid>`, payload on stdin. Talks to the core that owns the terminal
// ($HC_TERMINAL_SOCKET): an address means nothing to another core.
export async function runHook([agent, event, pidArg], { env = process.env, input = '', at = Date.now(), parentOf = ppid } = {}) {
  const terminal = env.HC_TERMINAL_ID;
  if (!terminal || !AGENTS[agent]) return;
  let p = {};
  try {
    p = JSON.parse(input) || {};
  } catch {}
  const hc = new Hc({ socket: env.HC_TERMINAL_SOCKET || socketPath(env), timeout: 1000 });
  const t = await hc.call('terminal.get', { terminal });
  const fg = t.foreground;
  const pid = Number(pidArg);
  const prev = decodeHook(t.labels?.[HOOK_LABEL]);
  // An agent behind a wrapper (Codex's node launcher, claude-sg) is looked up once with ps, which can take a tenth of a
  // second to start; its record names it (`via`), and its next events skip that.
  const known = prev && fg && prev.pid === fg.pid && prev.via === pid;
  if (!known && !speaksFor(fg, pid, agent, parentOf)) return;
  const mine = prev && prev.agent === agent && prev.pid === fg.pid ? prev : null;
  // Hooks run in the background, so a slow one can land after the next: the later event stands.
  if (mine && mine.at > at) return;
  const r = nextRecord(agent, event, p, mine, at);
  if (r === undefined) return;
  const rec = r && { agent: r.agent, pid: fg.pid, ...r };
  if (rec) delete rec.via;
  if (rec && pid !== fg.pid) rec.via = pid;
  const value = rec ? JSON.stringify(rec) : '';
  await hc.call('terminal.label', { terminal, labels: { [HOOK_LABEL]: value } });
}

const CLAUDE_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PermissionRequest', 'Stop', 'StopFailure', 'SessionEnd'];
const CODEX_EVENTS = ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PermissionRequest', 'Stop', 'Interrupt', 'SessionEnd'];

// One settings entry. Outside a herdr-core terminal only the shell's test runs; inside, `jo hook`
// goes to the background with the payload still in its stdin (through fd 3: a background job's own
// stdin is /dev/null), so the agent waits for neither. The group goes to /dev/null because the agent
// waits until its hook's stdout closes, and the background job would hold it open.
// A path in the home folder is written "$HOME"/…: the settings file is synced between machines and
// keeps no user's home in it.
export function hookCommand(node, script, agent, event, home = os.homedir()) {
  const lit = (s) => `'${s.replace(/'/g, `'\\''`)}'`;
  const q = (s) => (String(s).startsWith(home + '/') ? `"$HOME"${lit(String(s).slice(home.length))}` : lit(String(s)));
  return `[ -z "$HC_TERMINAL_ID" ] || { exec 3<&0; ${q(node)} ${q(script)} hook ${agent} ${event} "$PPID" <&3 & } >/dev/null 2>&1 ${MARK}`;
}

export function hookEntries(agent, node, script) {
  const events = agent === 'claude' ? CLAUDE_EVENTS : CODEX_EVENTS;
  // Claude stops a hook after `timeout` seconds; ours returns in milliseconds.
  return events.map((event) => ({ event, command: hookCommand(node, script, agent, event), ...(agent === 'claude' ? { timeout: 2 } : {}) }));
}

const isOurs = (h) => typeof h?.command === 'string' && h.command.includes(MARK);

// The settings without Jo's entries; everything else (Otty's, the user's own) exactly as it was.
export function withoutHooks(doc) {
  if (!doc?.hooks || typeof doc.hooks !== 'object' || Array.isArray(doc.hooks)) return doc;
  const hooks = {};
  let removed = false;
  for (const [event, groups] of Object.entries(doc.hooks)) {
    if (!Array.isArray(groups)) {
      hooks[event] = groups;
      continue;
    }
    const kept = [];
    for (const g of groups) {
      const hs = Array.isArray(g?.hooks) ? g.hooks.filter((h) => !isOurs(h)) : null;
      if (!hs || hs.length === g.hooks.length) kept.push(g);
      else {
        removed = true;
        if (hs.length) kept.push({ ...g, hooks: hs });
      }
    }
    if (kept.length || kept.length === groups.length) hooks[event] = kept;
  }
  if (!removed) return doc;
  const out = { ...doc, hooks };
  if (!Object.keys(hooks).length) delete out.hooks;
  return out;
}

// Jo's entries appended after the existing ones, so earlier entries keep their places (Codex trusts
// each hook by its position).
export function withHooks(doc, entries) {
  const out = { ...withoutHooks(doc) };
  const hooks = { ...(out.hooks || {}) };
  for (const { event, ...hook } of entries) hooks[event] = [...(hooks[event] || []), { hooks: [{ type: 'command', ...hook }] }];
  out.hooks = hooks;
  return out;
}

// Where each agent reads its hooks: Claude's settings.json in its config dir, Codex's hooks.json.
export function hookFiles(claudeDir, env = process.env) {
  return [
    { agent: 'claude', file: path.join(claudeDir, 'settings.json') },
    { agent: 'codex', file: path.join(env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'hooks.json') },
  ];
}

// Puts Jo's entries in (or takes them out of) one file. Agents reread these files while they run and
// every open session would see a half-written one, so it changes only through a rename, keeps the
// file's indent and mode, and leaves alone a file it cannot parse or an agent that is not installed.
export function setHooks(file, entries) {
  let text = null;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  if (text === null && (!entries.length || !fs.existsSync(path.dirname(file)))) return 'none';
  const doc = text === null ? {} : JSON.parse(text);
  const next = entries.length ? withHooks(doc, entries) : withoutHooks(doc);
  if (JSON.stringify(next) === JSON.stringify(doc)) return 'unchanged';
  const indent = text?.match(/^\{\r?\n([ \t]+)"/)?.[1] || '  ';
  const mode = text === null ? 0o644 : fs.statSync(file).mode & 0o777;
  const tmp = `${file}.jo-${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, indent) + '\n', { mode });
  fs.renameSync(tmp, file);
  return entries.length ? 'on' : 'off';
}

// Codex runs hooks only with [features] hooks = true in its config.toml.
export function codexHooksEnabled(env = process.env) {
  try {
    const toml = fs.readFileSync(path.join(env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'config.toml'), 'utf8');
    const features = toml.split(/^\[/m).find((s) => s.startsWith('features]'));
    return /^\s*hooks\s*=\s*true\b/m.test(features || '');
  } catch {
    return false;
  }
}
