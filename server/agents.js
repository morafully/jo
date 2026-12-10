// What runs in a terminal and what it is doing: what the agent's own hooks left in the terminal's
// labels (`jo hook`, server/hooks.js) when they are installed, else facts the terminal already
// carries: the program's own OSC 7501 report, the foreground process and the terminal title.
import path from 'node:path';

export const AGENTS = {
  claude: { label: 'Claude', apps: ['claude-code', 'claude'], bin: /^claude([-_.].*)?$/ },
  codex: { label: 'Codex', apps: ['codex'], bin: /^codex([-_.].*)?$/ },
  agy: { label: 'agy', apps: ['antigravity', 'agy'], bin: /^(agy|antigravity)$/ },
  // TRAE CLI: Coco answers to these names, and TRAE CLI Next takes them over once you let it switch, so the
  // executable behind them (`foreground.exe`, looked up by Sessions) tells the two apart.
  trae: { label: 'TRAE', apps: [], bin: /^(traecli|trae-cli|trae-agent|coco)$/, cmd: 'traecli' },
  traex: { label: 'TRAE', apps: [], bin: /^traex$/ },
  doubao: { label: '豆包', apps: [], bin: /^doubao$/ },
};

const SHELLS = new Set(['zsh', 'bash', 'sh', 'fish', 'nu', 'dash', 'ksh', 'tcsh', 'login', 'pwsh']);
const INTERPRETERS = new Set(['node', 'bun', 'deno', 'python', 'python3', 'npx']);
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;
// Status glyphs agents put in front of the title: braille spinners (Codex), ✳/◐/◑ (Claude), ✻ · •.
const LEAD_GLYPH = /^[⠀-⣿✳✻✶✢◐◑◒◓·•●○◉⏺]+\s*/u;
const SPINNER = /^[⠀-⣿◐◑◒◓]/u;

const base = (p) => path.basename(String(p || '')).replace(/^-/, '');

// An interactive shell: a shell binary with only flags (`zsh -l`), not one running a script (`bash claude-sg`).
export function isShell(fg) {
  if (!fg) return true;
  const argv = fg.argv || [];
  if (!SHELLS.has(base(argv[0] || fg.name))) return false;
  return !argv.slice(1).some((a) => !a.startsWith('-'));
}

export function agentOf(term) {
  const fg = term.foreground;
  if (!fg || isShell(fg)) return null;
  const app = term.status?.app;
  if (app) {
    for (const [key, a] of Object.entries(AGENTS)) if (a.apps.includes(app)) return key;
  }
  const argv = fg.argv || [];
  let bin = base(argv[0] || fg.name);
  if (INTERPRETERS.has(bin) && argv[1]) bin = base(argv[1]);
  // The executable goes first when Sessions looked it up; a wrapper script's is its shell, so the name still counts.
  for (const b of fg.exe ? [base(fg.exe), bin] : [bin]) for (const [key, a] of Object.entries(AGENTS)) if (a.bin.test(b)) return key;
  return null;
}

// The title without status glyphs, Codex's " | <folder>" tail, a bare thread id or a generic name.
export function cleanTitle(title, agent) {
  let t = String(title || '').replace(LEAD_GLYPH, '').trim();
  // Codex: "<title> | <dir>", led by "[ ! ] Action Required | " (its mark blinking to "[ . ]") on an approval.
  if (agent === 'codex') t = t.replace(/\s+\|\s+[^|]*$/, '').replace(/^\[[^\]|]{1,5}\][^|]*\|\s*/, '').trim();
  if (UUID.test(t) && t.replace(UUID, '').trim() === '') return '';
  if (/^(claude code|codex|antigravity|agy)$/i.test(t)) return '';
  return t;
}

export function titleSpins(title) {
  return SPINNER.test(String(title || ''));
}

// Codex prints its thread id in the title until the thread is named.
export function codexThreadId(title) {
  const m = String(title || '').match(UUID);
  return m ? m[0].toLowerCase() : null;
}

const STATES = new Set(['idle', 'working', 'done', 'blocked', 'error']);

// The agent's state: its own 7501 word when it reports, else what its title says (Codex spins while
// a turn runs). `local` is the fallback tracker for agents that do not report: {working, doneAt, blocked}.
export function stateOf(term, agent, local = {}) {
  if (!agent) return null;
  const st = term.status;
  if (st && STATES.has(st.state)) return st.state;
  if (titleSpins(term.title)) return 'working';
  if (local.blocked) return 'blocked';
  if (local.doneAt) return 'done';
  return 'idle';
}

// What `jo hook` left in `jo.hook`: JSON {agent, pid, sid, state, at, tool, bg, why, todo, tasks,
// transcript}. `pid` is the foreground process it speaks for; ids, names and counts only, never text.
export function decodeHook(s) {
  let h;
  try {
    h = JSON.parse(s || 'null');
  } catch {
    return null;
  }
  if (!h || typeof h !== 'object' || !AGENTS[h.agent] || !STATES.has(h.state) || !Number.isInteger(h.pid) || !Number.isFinite(h.at)) return null;
  return h;
}

// The hook's word while it is the latest news. Esc ends a turn without any hook, so the program's own
// signal wins when it changed after the last hook and disagrees: its 7501 word, or Codex's title
// spinner stopping. Two facts only hooks know outrank it: background tasks still running after Stop,
// and why a turn failed.
export function hookState(term, hook, local = {}) {
  if (!hook) return null;
  if (hook.bg || hook.state === 'error') return hook.state;
  const st = term.status;
  if (st && STATES.has(st.state)) return st.state !== hook.state && (term.status_ms || 0) > hook.at ? null : hook.state;
  if (hook.state === 'working' && (local.doneAt || 0) > hook.at) return null;
  return hook.state;
}

// Why a hook says it waits or failed: Claude's StopFailure kinds, and the tools that wait on you.
export const REASONS = {
  question: '在问你问题',
  plan: '计划等你批准',
  permission: '等你授权',
  rate_limit: '限流或额度用完，稍后再试',
  billing_error: '额度用完，检查套餐',
  authentication_failed: '登录失效，重新登录',
  oauth_org_not_allowed: '组织不允许这种登录',
  account_on_hold: '账号被暂停',
  verification_required: '账号需要验证',
  overloaded: 'API 过载，稍后再试',
  server_error: 'API 不可用，稍后再试',
  invalid_request: '请求无效（可能上下文太长）',
  model_not_found: '模型不可用',
  max_output_tokens: '输出超过上限',
  cloud_credential_error: '云凭证不可用',
  unknown: '未知错误',
};

// The user's last prompt in a transcript's tail (Claude's projects/<dir>/<id>.jsonl, a Codex rollout),
// first line, at most 80 characters. Tool results, slash commands, `!` input, task notifications and
// injected context are not prompts. Read on demand and kept in memory only.
export function lastPrompt(text, agent) {
  const lines = String(text || '').split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].includes('"user"')) continue;
    let r;
    try {
      r = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    const t = promptText(r, agent);
    if (t) return Array.from(t.split('\n').map((l) => l.trim()).find(Boolean)).slice(0, 80).join('');
  }
  return null;
}

// What Otty's hover card and inbox say under a title, from the transcript's tail: the command a shell
// call runs or waits to run ('$ npm test'), or the first line of the agent's last reply. Nothing after
// a new prompt, while it thinks, or while another tool runs. Read on demand and kept in memory only.
export function cardLine(text, agent) {
  const lines = String(text || '').split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    let r;
    try {
      r = JSON.parse(lines[i]);
    } catch {
      continue;
    }
    if (promptText(r, agent)) return null;
    const said = lastSaid(r, agent);
    if (said !== undefined) return said;
  }
  return null;
}

const firstLine = (t) => Array.from(String(t).split('\n').map((l) => l.trim()).find(Boolean) || '').slice(0, 120).join('') || null;

// undefined: the record says nothing either way (a tool result, a thought, metadata).
export function lastSaid(r, agent) {
  if (agent === 'claude') {
    const c = r?.type === 'assistant' && !r.isSidechain ? r.message?.content : null;
    const b = Array.isArray(c) ? c[c.length - 1] : null;
    if (b?.type === 'tool_use') return b.name === 'Bash' && b.input?.command ? '$ ' + firstLine(b.input.command) : null;
    if (b?.type === 'text') return firstLine(b.text) ?? undefined;
    return undefined;
  }
  if (agent === 'codex') {
    const p = r?.type === 'response_item' ? r.payload : null;
    if (p?.type === 'function_call' || p?.type === 'custom_tool_call') {
      if (p.name === 'exec') return scriptCmd(p.input);
      if (!/^(shell|exec_command|shell_command|local_shell)$/.test(p.name)) return null;
      let a = {};
      try {
        a = JSON.parse(p.arguments || '{}');
      } catch {}
      const cmd = typeof a.cmd === 'string' ? a.cmd : Array.isArray(a.command) ? a.command[a.command.length - 1] : a.command;
      return typeof cmd === 'string' && cmd.trim() ? '$ ' + firstLine(cmd) : null;
    }
    if (p?.type === 'message' && p.role === 'assistant') return firstLine((p.content || []).filter((b) => b?.type === 'output_text').map((b) => b.text).join('\n')) ?? undefined;
    return undefined;
  }
  return undefined;
}

// Codex 0.15x runs commands from a script in its `exec` tool: the first `tools.exec_command({cmd: "…"})`.
function scriptCmd(src) {
  const m = /tools\.exec_command\(\s*\{\s*["']?cmd["']?\s*:\s*(["'])((?:\\.|(?!\1)[^\\])*)\1/.exec(String(src || ''));
  if (!m) return null;
  let cmd = null;
  try {
    cmd = JSON.parse('"' + (m[1] === '"' ? m[2] : m[2].replace(/\\'/g, "'").replace(/"/g, '\\"')) + '"');
  } catch {}
  return typeof cmd === 'string' && cmd.trim() ? '$ ' + firstLine(cmd) : null;
}

export function promptText(r, agent) {
  let parts = [];
  if (agent === 'claude') {
    const c = r?.type === 'user' && !r.isMeta && !r.isSidechain ? r.message?.content : null;
    if (typeof c === 'string') parts = [c];
    else if (Array.isArray(c) && !c.some((b) => b?.type === 'tool_result')) parts = c.filter((b) => b?.type === 'text').map((b) => b.text);
  } else if (agent === 'codex') {
    const p = r?.type === 'response_item' ? r.payload : null;
    if (p?.type === 'message' && p.role === 'user') parts = (p.content || []).filter((b) => b?.type === 'input_text').map((b) => b.text);
  }
  const t = parts.join(' ').trim();
  return !t || /^(<|\[Request interrupted|# AGENTS\.md)/.test(t) ? null : t;
}

// A dialog waiting for a key, read from the bottom of the screen, for agents that do not report one
// (Codex; Claude before it starts reporting, as at its folder-trust question).
const DIALOGS = [/(press )?enter to (confirm|continue)/i, /would you like to (run|make|apply|allow)/i, /do you trust/i, /\ballow\b.{0,60}\?/i];
export function dialogOf(text) {
  const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean).slice(-14);
  for (const re of DIALOGS) {
    const i = lines.findIndex((l) => re.test(l));
    if (i < 0) continue;
    // "Press enter…" says nothing; the nearest question or notice above it does.
    if (/^(press )?enter to/i.test(lines[i])) {
      for (let j = i - 1; j >= 0; j--) if (/[?!？！]/.test(lines[j])) return lines[j].replace(/^[^\p{L}\p{N}]+/u, '').slice(0, 120);
    }
    return lines[i].slice(0, 120);
  }
  return null;
}

function shellQuote(s) {
  return /^[A-Za-z0-9_@%+=:,./-]+$/.test(s) ? s : `'${String(s).replace(/'/g, `'\\''`)}'`;
}

// Flags worth keeping from the original command line when the conversation is reopened.
const KEEP_FLAGS = {
  claude: ['--dangerously-skip-permissions', '--verbose', '--ide', '--chrome'],
  codex: ['--dangerously-bypass-approvals-and-sandbox', '--yolo', '--full-auto', '--search'],
  agy: ['--dangerously-skip-permissions'],
  trae: ['--yolo', '-y'],
  traex: ['-y', '--dangerously-bypass-approvals-and-sandbox', '--yolo'],
  doubao: ['--dangerously-bypass-approvals-and-sandbox'],
};

// The shell line that reopens a conversation: `claude --resume <id>`, `codex resume <id>`,
// `agy --conversation <id>` (or `agy --continue` when its id is unknown), `traecli --resume <id>` (Coco
// picks one itself without), `traex resume --last`, `doubao --resume <id>` (or `doubao -c`, the folder's
// latest).
export function resumeLine(agent, id, argv = []) {
  const flags = (KEEP_FLAGS[agent] || []).filter((f) => argv.includes(f));
  let bin = argv[0] && !INTERPRETERS.has(base(argv[0])) ? argv[0] : null;
  if (!bin || !AGENTS[agent].bin.test(base(bin))) bin = AGENTS[agent].cmd || agent;
  bin = base(bin);
  let parts;
  if (agent === 'claude') parts = [bin, ...flags, '--resume', id];
  else if (agent === 'codex') parts = [bin, 'resume', ...flags, id || '--last'];
  else if (agent === 'agy') parts = id ? [bin, ...flags, '--conversation', id] : [bin, ...flags, '--continue'];
  else if (agent === 'trae') parts = [bin, ...flags, '--resume', id];
  else if (agent === 'traex') parts = [bin, 'resume', ...flags, id || '--last'];
  else if (agent === 'doubao') parts = id ? [bin, ...flags, '--resume', id] : [bin, ...flags, '-c'];
  else return null;
  return parts.filter(Boolean).map(shellQuote).join(' ');
}

export function keptFlags(agent, argv = []) {
  return (KEEP_FLAGS[agent] || []).filter((f) => argv.includes(f));
}

// The shell line that opens a copy of a conversation and leaves the original alone:
// `claude --resume <id> --fork-session`, `codex fork <id>`.
export function forkLine(agent, id, argv = []) {
  if (!id || (agent !== 'claude' && agent !== 'codex')) return null;
  const line = resumeLine(agent, id, argv);
  return agent === 'claude' ? `${line} --fork-session` : line.replace(/^(\S+) resume /, '$1 fork ');
}

// Labels hold one resume record per terminal: "<agent>:<id>:<root pid>[:<flags>]". The root pid tells
// a recovered terminal (new shell, new pid) from one whose agent simply exited.
export function encodeResume({ agent, id, pid, flags = [] }) {
  return `${agent}:${id || ''}:${pid}` + (flags.length ? `:${flags.join(',')}` : '');
}

export function decodeResume(s) {
  const m = String(s || '').match(/^([a-z]+):([^:]*):(\d+)(?::([^:]*))?$/);
  return m && Object.hasOwn(AGENTS, m[1]) ? { agent: m[1], id: m[2] || null, pid: Number(m[3]), flags: m[4] ? m[4].split(',') : [] } : null;
}
