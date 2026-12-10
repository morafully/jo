import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { nextRecord, speaksFor, runHook, hookCommand, hookEntries, withHooks, withoutHooks, setHooks, MARK } from '../server/hooks.js';

// Payload fields as Claude Code 2.1.311 sent them to a hook on this Mac.
const sid = 'a4e367c3-b24d-49d8-8b23-e92e01a6dc2a';
const transcript = `/Users/u/.config/claude/projects/-tmp-bwork/${sid}.jsonl`;
const base = { session_id: sid, transcript_path: transcript, cwd: '/tmp/bwork' };

test('each Claude event moves the record the way the row should read', () => {
  assert.equal(nextRecord('claude', 'SessionStart', { ...base, source: 'startup' }, null, 1).state, 'idle');
  const working = nextRecord('claude', 'UserPromptSubmit', { ...base, prompt: 'x' }, null, 2);
  assert.deepEqual([working.state, working.sid, working.transcript, working.tool], ['working', sid, transcript, '']);
  assert.equal('prompt' in working, false);
  const bash = nextRecord('claude', 'PreToolUse', { ...base, tool_name: 'Bash', tool_input: { command: 'sleep 25' } }, working, 3);
  assert.deepEqual([bash.state, bash.tool, JSON.stringify(bash).includes('sleep')], ['working', 'Bash', false]);
  assert.equal(nextRecord('claude', 'PostToolUse', { ...base, tool_name: 'Bash' }, bash, 4).tool, '');
  const asking = nextRecord('claude', 'PreToolUse', { ...base, tool_name: 'AskUserQuestion' }, bash, 5);
  assert.deepEqual([asking.state, asking.why], ['blocked', 'question']);
  assert.deepEqual([nextRecord('claude', 'PermissionRequest', base, bash, 6).state, nextRecord('claude', 'PermissionRequest', base, bash, 6).why], ['blocked', 'permission']);
  assert.equal(nextRecord('claude', 'SessionEnd', base, bash, 7), null);
  assert.equal(nextRecord('claude', 'Notification', base, bash, 7), undefined);
  assert.equal(nextRecord('claude', 'SubagentStop', base, bash, 7), undefined);
});

test('Stop with a background task still running is not done', () => {
  const running = [{ id: 'bwk0gwzqa', type: 'shell', status: 'running', description: 'Run sleep 25 in background', command: 'sleep 25' }];
  const r = nextRecord('claude', 'Stop', { ...base, last_assistant_message: 'ok', background_tasks: running }, null, 1);
  assert.deepEqual([r.state, r.bg, JSON.stringify(r).includes('sleep')], ['working', 1, false]);
  assert.deepEqual([nextRecord('claude', 'Stop', { ...base, background_tasks: [] }, r, 2).state, nextRecord('claude', 'Stop', { ...base, background_tasks: [] }, r, 2).bg], ['done', 0]);
  assert.equal(nextRecord('claude', 'Stop', base, r, 2).state, 'done');
});

test('a failed turn keeps only the kind of failure', () => {
  assert.deepEqual([nextRecord('claude', 'StopFailure', { ...base, error: 'rate_limit' }).state, nextRecord('claude', 'StopFailure', { ...base, error: 'rate_limit' }).why], ['error', 'rate_limit']);
  assert.equal(nextRecord('claude', 'StopFailure', { ...base, error: 'API Error: 529 {"type":"overloaded"}' }).why, 'unknown');
});

test('todo progress is counts only, and belongs to one session', () => {
  const todos = [{ content: '写测试', status: 'completed', activeForm: '写测试中' }, { content: '改文档', status: 'in_progress' }, { content: '发布', status: 'pending' }];
  const r = nextRecord('claude', 'PostToolUse', { ...base, tool_name: 'TodoWrite', tool_input: { todos } }, null, 1);
  assert.deepEqual(r.todo, [1, 3]);
  assert.equal(JSON.stringify(r).includes('写测试'), false);
  assert.deepEqual(nextRecord('claude', 'UserPromptSubmit', base, r, 2).todo, [1, 3]);
  assert.equal(nextRecord('claude', 'SessionStart', { ...base, session_id: 'other' }, r, 3).todo, null);
  let t = nextRecord('claude', 'PostToolUse', { ...base, tool_name: 'TaskCreate', tool_input: { subject: '密文' }, tool_response: { task: { id: '1', subject: '密文' } } }, null, 1);
  t = nextRecord('claude', 'PostToolUse', { ...base, tool_name: 'TaskCreate', tool_response: 'Task #2 created successfully: x' }, t, 2);
  t = nextRecord('claude', 'PostToolUse', { ...base, tool_name: 'TaskUpdate', tool_input: { taskId: '1', status: 'completed' } }, t, 3);
  assert.deepEqual([t.todo, JSON.stringify(t).includes('密文')], [[1, 2], false]);
  t = nextRecord('claude', 'PostToolUse', { ...base, tool_name: 'TaskUpdate', tool_input: { taskId: '2', status: 'deleted' } }, t, 4);
  assert.deepEqual(t.todo, [1, 1]);
});

test('Codex: its thread-naming side thread is not the session, and Esc ends the turn', () => {
  // Codex 0.153 fired these for one prompt: the main thread, then a side thread naming it (no transcript).
  const main = { session_id: '01a22254-4c21-7ba0-b689-b64246de5eda', transcript_path: '/Users/u/.codex/sessions/2026/11/28/rollout-x.jsonl', turn_id: 't1' };
  const side = { session_id: '01a22255-b019-79f1-a1b5-2327f69b68ea', transcript_path: null, model: 'gpt-5.6-luna', last_assistant_message: '{"title":"运行 echo hi"}' };
  const r = nextRecord('codex', 'UserPromptSubmit', { ...main, prompt: 'x' }, null, 1);
  assert.deepEqual([r.state, r.sid], ['working', main.session_id]);
  assert.equal(nextRecord('codex', 'SessionStart', side, r, 2), undefined);
  assert.equal(nextRecord('codex', 'Stop', side, r, 3), undefined);
  assert.equal(nextRecord('codex', 'PreToolUse', { ...main, tool_name: 'exec_command' }, r, 4).tool, 'exec_command');
  assert.equal(nextRecord('codex', 'Interrupt', main, r, 5).state, 'idle');
  assert.ok(hookEntries('codex', 'n', 's').some((e) => e.event === 'Interrupt'));
});

test('a hook speaks for the program in front, or the agent a wrapper runs, never a nested claude -p', () => {
  const claude = { pid: 59819, argv: ['claude', '--dangerously-skip-permissions'] };
  assert.equal(speaksFor(claude, 59819, 'claude'), true);
  assert.equal(speaksFor(claude, 61000, 'claude', () => 59819), false); // claude -p the agent started
  assert.equal(speaksFor({ pid: 500, argv: ['bash', '/x/claude-sg'] }, 501, 'claude', () => 500), true);
  assert.equal(speaksFor({ pid: 44700, argv: ['node', '/u/.npm-global/bin/codex'] }, 44701, 'codex', () => 44700), true);
  assert.equal(speaksFor({ pid: 500, argv: ['bash', '/x/claude-sg'] }, 777, 'claude', () => 1), false);
  assert.equal(speaksFor(claude, 0, 'claude'), false);
});

// A stand-in core on a unix socket: terminal.get and terminal.label, one JSON line per connection.
function fakeCore(term) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jo-hook-'));
  const sock = path.join(dir, 'core.sock');
  const calls = [];
  const srv = net.createServer((c) => {
    let buf = '';
    c.on('data', (d) => {
      buf += d;
      if (!buf.includes('\n')) return;
      const m = JSON.parse(buf.slice(0, buf.indexOf('\n')));
      calls.push([m.method, m.params]);
      if (m.method === 'terminal.label') Object.assign(term.labels, m.params.labels);
      c.end(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: term }) + '\n');
    });
  });
  return new Promise((resolve) => srv.listen(sock, () => resolve({ sock, calls, term, close: () => srv.close() })));
}

test('runHook writes the record into the terminal it runs in, through that terminal core', async () => {
  const core = await fakeCore({ address: 't1', foreground: { pid: 59819, argv: ['claude'] }, labels: {} });
  const env = { HC_TERMINAL_ID: 't1', HC_TERMINAL_SOCKET: core.sock };
  await runHook(['claude', 'UserPromptSubmit', '59819'], { env, input: JSON.stringify({ ...base, prompt: '机密' }), at: 10 });
  const rec = JSON.parse(core.term.labels['jo.hook']);
  assert.deepEqual([rec.agent, rec.pid, rec.state, rec.at, rec.sid], ['claude', 59819, 'working', 10, sid]);
  assert.equal(core.term.labels['jo.hook'].includes('机密'), false);
  // A slower hook from before lands after a later one: the later stands.
  await runHook(['claude', 'Stop', '59819'], { env, input: JSON.stringify(base), at: 5 });
  assert.equal(JSON.parse(core.term.labels['jo.hook']).state, 'working');
  // A claude -p the agent runs (another pid whose parent is the agent) writes nothing.
  await runHook(['claude', 'Stop', String(process.pid)], { env, input: JSON.stringify(base), at: 20 });
  assert.equal(JSON.parse(core.term.labels['jo.hook']).state, 'working');
  await runHook(['claude', 'SessionEnd', '59819'], { env, input: '{}', at: 30 });
  assert.equal(core.term.labels['jo.hook'], '');
  core.close();
});

test('an agent behind a wrapper is looked up once; its next events go without ps', async () => {
  const core = await fakeCore({ address: 't1', foreground: { pid: 44700, argv: ['node', '/u/.npm-global/bin/codex'] }, labels: {} });
  const env = { HC_TERMINAL_ID: 't1', HC_TERMINAL_SOCKET: core.sock };
  const asked = [];
  const parentOf = (pid) => (asked.push(pid), pid === 44701 ? 44700 : 1);
  const codex = { session_id: 'c1', transcript_path: '/u/.codex/sessions/2026/12/10/rollout-c1.jsonl', cwd: '/tmp' };
  await runHook(['codex', 'UserPromptSubmit', '44701'], { env, input: JSON.stringify(codex), at: 10, parentOf });
  assert.deepEqual(asked, [44701]);
  assert.equal(JSON.parse(core.term.labels['jo.hook']).via, 44701);
  await runHook(['codex', 'Stop', '44701'], { env, input: JSON.stringify(codex), at: 20, parentOf });
  assert.deepEqual(asked, [44701]);
  assert.equal(JSON.parse(core.term.labels['jo.hook']).state, 'done');
  // Another process under the agent (a codex exec it runs) is still asked about, and writes nothing.
  await runHook(['codex', 'Stop', '50000'], { env, input: JSON.stringify(codex), at: 30, parentOf });
  assert.deepEqual(asked, [44701, 50000]);
  assert.equal(JSON.parse(core.term.labels['jo.hook']).at, 20);
  core.close();
});

test('the settings entry costs only a shell test outside herdr-core, and backgrounds the hook inside', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jo-cmd-'));
  const out = path.join(dir, 'out');
  const fakeNode = path.join(dir, 'node');
  fs.writeFileSync(fakeNode, `#!/bin/sh\nsleep 0.3; { printf '%s|' "$@"; cat; } > ${out}\n`, { mode: 0o755 });
  const cmd = hookCommand(fakeNode, '/j/bin/jo.js', 'claude', 'Stop');
  assert.ok(cmd.endsWith(MARK));
  execFileSync('/bin/sh', ['-c', cmd], { input: '{"a":1}', env: { PATH: process.env.PATH } });
  assert.equal(fs.existsSync(out), false);
  const t0 = Date.now();
  execFileSync('/bin/sh', ['-c', cmd], { input: '{"session_id":"x"}', env: { PATH: process.env.PATH, HC_TERMINAL_ID: 't1' } });
  assert.ok(Date.now() - t0 < 250, 'the agent does not wait for the hook');
  // macOS checks a freshly written script on its first run, which can take a while.
  for (let i = 0; i < 30 && !fs.existsSync(out); i++) execFileSync('/bin/sleep', ['0.1']);
  execFileSync('/bin/sleep', ['0.1']);
  assert.match(fs.readFileSync(out, 'utf8'), /^\/j\/bin\/jo\.js\|hook\|claude\|Stop\|\d+\|\{"session_id":"x"\}$/);
});

test('the settings entry names paths in the home folder through $HOME', () => {
  const cmd = hookCommand('/usr/local/bin/node', '/Users/someone/Projects/jo/bin/jo.js', 'claude', 'Stop', '/Users/someone');
  assert.ok(!cmd.includes('/Users/someone'));
  assert.ok(cmd.includes(`'/usr/local/bin/node' "$HOME"'/Projects/jo/bin/jo.js' hook claude Stop`));
  const out = execFileSync('/bin/sh', ['-c', `HOME=/Users/someone; set -- ${cmd.split(' hook ')[0].split('; ')[1]}; printf '%s\\n' "$2"`]).toString();
  assert.equal(out.trim(), '/Users/someone/Projects/jo/bin/jo.js');
});

// Shaped like ~/.config/claude/settings.json on this Mac: Otty's entries and the user's own.
const userSettings = () => ({
  cleanupPeriodDays: 90,
  hooks: {
    Stop: [
      { hooks: [{ type: 'command', command: "OTTY_CLI='/Applications/Otty.app/Contents/MacOS/otty-cli' '/Applications/Otty.app/Contents/Resources/agent-integration/claude/otty-hook.sh' idle \"$PPID\"" }] },
      { hooks: [{ type: 'command', command: 'bash "$HOME/.config/claude/hooks/play-sound-cue.sh" complete', timeout: 2 }] },
    ],
    UserPromptSubmit: [{ hooks: [{ type: 'command', command: '/usr/bin/python3 "$HOME/.config/claude/hooks/claude-fork.py" hook "$PPID"', timeout: 20 }] }],
  },
  theme: 'auto',
});

test("Jo's entries go after everyone else's and come out leaving the rest exactly as it was", () => {
  const entries = hookEntries('claude', '/usr/local/bin/node', '/j/bin/jo.js');
  const on = withHooks(userSettings(), entries);
  assert.equal(on.hooks.Stop.length, 3);
  assert.deepEqual(on.hooks.Stop.slice(0, 2), userSettings().hooks.Stop);
  assert.ok(on.hooks.SessionEnd[0].hooks[0].command.includes('hook claude SessionEnd'));
  assert.deepEqual(withHooks(on, entries), on);
  assert.deepEqual(withoutHooks(on), userSettings());
  assert.deepEqual(Object.keys(withoutHooks(on)), Object.keys(userSettings()));
  // An entry of ours that someone put in a group with their own: only ours goes.
  const mixed = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'say hi' }, { type: 'command', command: `x ${MARK}` }] }], Empty: [] } };
  assert.deepEqual(withoutHooks(mixed), { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'say hi' }] }], Empty: [] } });
  assert.deepEqual(withoutHooks({ hooks: { Stop: [{ hooks: [{ command: `x ${MARK}` }] }] } }), {});
  assert.equal(hookEntries('codex', 'n', 's').some((e) => 'timeout' in e), false);
});

test('a settings file changes only by rename, keeps its mode, and one it cannot read stays', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jo-set-'));
  const file = path.join(dir, 'settings.json');
  const text = JSON.stringify(userSettings(), null, 2) + '\n';
  fs.writeFileSync(file, text, { mode: 0o600 });
  const entries = hookEntries('claude', 'node', 'jo.js');
  assert.equal(setHooks(file, entries), 'on');
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(setHooks(file, entries), 'unchanged');
  assert.equal(setHooks(file, []), 'off');
  assert.equal(fs.readFileSync(file, 'utf8'), text);
  assert.deepEqual(fs.readdirSync(dir), ['settings.json']);
  fs.writeFileSync(file, '{ broken');
  assert.throws(() => setHooks(file, entries));
  assert.equal(fs.readFileSync(file, 'utf8'), '{ broken');
  assert.equal(setHooks(path.join(dir, 'nope', 'hooks.json'), entries), 'none');
});
