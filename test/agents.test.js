import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentOf, cleanTitle, stateOf, resumeLine, encodeResume, decodeResume, codexThreadId, keptFlags, dialogOf, decodeHook, lastPrompt, cardLine, forkLine } from '../server/agents.js';

// Foregrounds as herdr-core reported them on this Mac (claude 2.1.311, codex 0.153.0, agy 1.5.18).
const claude = { argv: ['claude', '--dangerously-skip-permissions'], name: '2.1.311', pid: 43123 };
const codex = { argv: ['node', '/Users/u/.npm-global/bin/codex'], name: 'node', pid: 44700 };
const agy = { argv: ['agy', '--dangerously-skip-permissions'], name: 'agy', pid: 47353 };
const zsh = { argv: ['/bin/zsh', '-l'], name: 'zsh', pid: 42916 };
// TRAE CLI as ps and lsof saw it here (Coco 0.121.1, TRAE CLI Next 0.217.0 behind the same name); Doubao
// CLI 2.38.4 starts from its npm launcher, as Codex does.
const coco = { argv: ['traecli', '-y'], name: 'traecli', pid: 5532, exe: '/Users/u/.local/share/coco/coco' };
const traex = { argv: ['traecli'], name: 'traecli', pid: 11039, exe: '/Users/u/.local/share/traex/releases/0.217.0-aarch64-apple-darwin/traex' };
const doubao = { argv: ['node', '/opt/homebrew/bin/doubao', '--dangerously-bypass-approvals-and-sandbox'], name: 'node', pid: 52001 };

test('agent from 7501 app, else from the foreground command', () => {
  assert.equal(agentOf({ foreground: claude, status: { app: 'claude-code', state: 'idle' } }), 'claude');
  assert.equal(agentOf({ foreground: codex, status: null }), 'codex');
  assert.equal(agentOf({ foreground: agy, status: { app: 'antigravity', state: 'blocked' } }), 'agy');
  assert.equal(agentOf({ foreground: { argv: ['bash', '/x/claude-sg'], name: 'bash' }, status: { app: 'claude-code', state: 'working' } }), 'claude');
  assert.equal(agentOf({ foreground: { argv: ['vim', 'x'], name: 'vim' } }), null);
});

test('TRAE CLI is Coco or Next by the executable behind its name; Doubao by its launcher', () => {
  assert.equal(agentOf({ foreground: coco, status: null }), 'trae');
  assert.equal(agentOf({ foreground: traex, status: null }), 'traex');
  assert.equal(agentOf({ foreground: { ...traex, exe: null }, status: null }), 'trae');
  assert.equal(agentOf({ foreground: { ...coco, exe: '/bin/bash' }, status: null }), 'trae');
  assert.equal(agentOf({ foreground: doubao, status: null }), 'doubao');
});

test('a shell in front is never an agent, even with a stale status', () => {
  assert.equal(agentOf({ foreground: zsh, status: { app: 'claude-code', state: 'done' } }), null);
  assert.equal(agentOf({ foreground: { argv: ['-zsh'], name: '-zsh' } }), null);
  assert.equal(agentOf({ foreground: null }), null);
});

test('titles lose status glyphs, the Codex folder tail and bare ids', () => {
  assert.equal(cleanTitle('✳ 【进行中】改表换表【未沉淀】', 'claude'), '【进行中】改表换表【未沉淀】');
  assert.equal(cleanTitle('◐ 只回复 ok 测试', 'claude'), '只回复 ok 测试');
  assert.equal(cleanTitle('⠇ 回复 ok | jo', 'codex'), '回复 ok');
  assert.equal(cleanTitle('回复 ok | jo', 'codex'), '回复 ok');
  assert.equal(cleanTitle('[ ! ] Action Required | 创建 codex-ok.txt | jo-notes', 'codex'), '创建 codex-ok.txt');
  assert.equal(cleanTitle('[ . ] Action Required | 创建 codex-ok.txt | jo-notes', 'codex'), '创建 codex-ok.txt');
  assert.equal(cleanTitle('⠋ 01a221ed-f003-7d93-9a2f-bffd9c0c44c2 | jo', 'codex'), '');
  assert.equal(cleanTitle('Claude Code', 'claude'), '');
  assert.equal(cleanTitle('【进行中】新会话【未沉淀】', 'agy'), '【进行中】新会话【未沉淀】');
});

test('codex thread id comes from its early title', () => {
  assert.equal(codexThreadId('⠋ 01A221ED-f003-7d93-9a2f-bffd9c0c44c2 | jo'), '01a221ed-f003-7d93-9a2f-bffd9c0c44c2');
  assert.equal(codexThreadId('回复 ok | jo'), null);
});

test('state: the 7501 word wins, otherwise the title spinner and the local done mark', () => {
  assert.equal(stateOf({ status: { state: 'blocked' }, title: '' }, 'agy'), 'blocked');
  assert.equal(stateOf({ status: null, title: '⠙ x | jo' }, 'codex'), 'working');
  assert.equal(stateOf({ status: null, title: 'x | jo' }, 'codex', { doneAt: 5 }), 'done');
  assert.equal(stateOf({ status: null, title: 'x | jo' }, 'codex', {}), 'idle');
  assert.equal(stateOf({ status: { state: 'done' } }, null), null);
});

test('a dialog on screen is found for agents that do not report one', () => {
  // Codex 0.153.0's update and hook-review screens, as hc read returned them.
  const update = '  ✨ Update available! 0.153.0 -> 0.169.0\n  Release notes: https://x\n› 1. Update now\n  2. Skip\n  Press enter to continue\n';
  assert.equal(dialogOf(update), 'Update available! 0.153.0 -> 0.169.0');
  assert.equal(dialogOf('  Hooks need review\n  5 hooks are new or changed.\n› 1. Review hooks\n  Press enter to confirm or esc to go back'), 'Press enter to confirm or esc to go back');
  assert.equal(dialogOf('Would you like to run the following command?\n  $ rm -rf build\n› 1. Yes, proceed'), 'Would you like to run the following command?');
  assert.equal(dialogOf('› Ask Codex to do anything\n  gpt · ~/Projects/jo'), null);
  // Claude 2.1.311's folder-trust question, shown before it reports any status.
  const trust = ' Accessing workspace:\n /tmp/demo/web-app\n Quick safety check: Is this a project you created or one you trust? (Like your own code, a\n well-known open source project, or work from your team). If not, take a moment to review what\'s in\n this folder first.\n Claude Code\'ll be able to read, edit, and execute files here.\n Security guide\n ❯ No, exit\n   Yes, I trust this folder\n Enter to confirm · Esc to cancel\n';
  assert.equal(dialogOf(trust), 'Quick safety check: Is this a project you created or one you trust? (Like your own code, a');
  assert.equal(dialogOf(' ❯ \n ⏵⏵ bypass permissions on (shift+tab to cycle)'), null);
  assert.equal(stateOf({ status: null, title: 'x | jo' }, 'codex', { blocked: 'Update available!' }), 'blocked');
  assert.equal(stateOf({ status: null, title: '⠙ x | jo' }, 'codex', { blocked: 'old' }), 'working');
});

test('resume lines keep the permission flag the session ran with', () => {
  assert.equal(resumeLine('claude', 'f357aa57-b58c-41ab-8649-1f8f62fac211', claude.argv), 'claude --dangerously-skip-permissions --resume f357aa57-b58c-41ab-8649-1f8f62fac211');
  assert.equal(resumeLine('codex', '01a221ed-f003-7d93-9a2f-bffd9c0c44c2', codex.argv), 'codex resume 01a221ed-f003-7d93-9a2f-bffd9c0c44c2');
  assert.equal(resumeLine('codex', null, codex.argv), 'codex resume --last');
  assert.equal(resumeLine('agy', 'abc123', agy.argv), 'agy --dangerously-skip-permissions --conversation abc123');
  assert.equal(resumeLine('agy', null, agy.argv), 'agy --dangerously-skip-permissions --continue');
  assert.equal(resumeLine('claude', 'x', ['claude-sg', '--verbose']), 'claude-sg --verbose --resume x');
  assert.deepEqual(keptFlags('claude', claude.argv), ['--dangerously-skip-permissions']);
  assert.equal(resumeLine('trae', 'e322523c-5cd8-4095-99cc-5aba5e235357', coco.argv), 'traecli -y --resume e322523c-5cd8-4095-99cc-5aba5e235357');
  assert.equal(resumeLine('trae', null, ['-y']), 'traecli -y --resume');
  assert.equal(resumeLine('traex', null, traex.argv), 'traex resume --last');
  assert.equal(resumeLine('traex', null, ['-y']), 'traex resume -y --last');
  assert.equal(resumeLine('doubao', null, doubao.argv), 'doubao --dangerously-bypass-approvals-and-sandbox -c');
  assert.equal(resumeLine('doubao', 'abc', []), 'doubao --resume abc');
});

test('resume records round-trip through a label', () => {
  const r = { agent: 'claude', id: 'f357aa57-b58c-41ab-8649-1f8f62fac211', pid: 42916, flags: ['--dangerously-skip-permissions'] };
  assert.equal(encodeResume(r), 'claude:f357aa57-b58c-41ab-8649-1f8f62fac211:42916:--dangerously-skip-permissions');
  assert.deepEqual(decodeResume(encodeResume(r)), r);
  assert.deepEqual(decodeResume('agy::77'), { agent: 'agy', id: null, pid: 77, flags: [] });
  assert.equal(decodeResume('vim:x:1'), null);
  assert.equal(decodeResume('constructor:x:1'), null);
  assert.deepEqual(decodeResume('traex::77:-y'), { agent: 'traex', id: null, pid: 77, flags: ['-y'] });
});

test('a hook record is read only when it is whole', () => {
  const r = { agent: 'claude', pid: 1, sid: 'x', state: 'done', at: 5 };
  assert.deepEqual(decodeHook(JSON.stringify(r)), r);
  assert.equal(decodeHook(JSON.stringify({ ...r, state: 'thinking' })), null);
  assert.equal(decodeHook(JSON.stringify({ ...r, agent: 'vim' })), null);
  assert.equal(decodeHook('claude:1:done'), null);
  assert.equal(decodeHook(''), null);
});

test('the last prompt is the newest thing you typed, first line, 80 characters', () => {
  // Claude 2.1.311 transcript records: a prompt, a tool result, a task notification, a slash command.
  const claude = [
    { type: 'user', message: { role: 'user', content: '第一句\n第二行' } },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'ok' }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', content: 'output' }] } },
    { type: 'user', message: { content: '<task-notification>\n<task-id>b1</task-id>' } },
    { type: 'user', isMeta: true, message: { content: 'Caveat' } },
    { type: 'user', message: { content: [{ type: 'text', text: '<command-name>/exit</command-name>' }] } },
  ].map((r) => JSON.stringify(r)).join('\n');
  assert.equal(lastPrompt('{"partial line\n' + claude, 'claude'), '第一句');
  assert.equal(lastPrompt(JSON.stringify({ type: 'user', message: { content: [{ type: 'image' }, { type: 'text', text: 'x'.repeat(100) }] } }), 'claude'), 'x'.repeat(80));
  // Codex 0.153 rollout: its injected context comes as user messages too.
  const codex = [
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '只回复 ok' }] } },
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>…' }] } },
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '# AGENTS.md instructions' }] } },
  ].map((r) => JSON.stringify(r)).join('\n');
  assert.equal(lastPrompt(codex, 'codex'), '只回复 ok');
  assert.equal(lastPrompt('', 'claude'), null);
});

test('the card line is the command running or waiting, or the first line of the last reply', () => {
  const j = (rs) => rs.map((r) => JSON.stringify(r)).join('\n');
  const prompt = { type: 'user', message: { content: '检查构建' } };
  const bash = { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'npm test\n--watch' } }] } };
  const result = { type: 'user', message: { content: [{ type: 'tool_result', content: 'ok' }] } };
  const reply = { type: 'assistant', message: { content: [{ type: 'text', text: '\n构建没问题。\n细节' }] } };
  const todo = { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'TodoWrite', input: {} }] } };
  assert.equal(cardLine(j([prompt, bash]), 'claude'), '$ npm test');
  assert.equal(cardLine(j([prompt, bash, result]), 'claude'), '$ npm test');
  assert.equal(cardLine(j([prompt, bash, result, reply]), 'claude'), '构建没问题。');
  // As in Otty: nothing while another tool runs, or right after a new prompt.
  assert.equal(cardLine(j([prompt, bash, todo]), 'claude'), null);
  assert.equal(cardLine(j([prompt, reply, prompt]), 'claude'), null);
  const codex = [
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'hi' }] } },
    { type: 'response_item', payload: { type: 'function_call', name: 'exec_command', arguments: JSON.stringify({ cmd: 'ls -la' }) } },
  ];
  assert.equal(cardLine(j(codex), 'codex'), '$ ls -la');
  assert.equal(cardLine(j([...codex, { type: 'response_item', payload: { type: 'function_call', name: 'shell', arguments: JSON.stringify({ command: ['bash', '-lc', 'git status'] }) } }]), 'codex'), '$ git status');
  assert.equal(cardLine(j([...codex, { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Done.' }] } }]), 'codex'), 'Done.');
  // Codex 0.15x: a command inside the script of its `exec` tool; a script that only polls says nothing.
  const exec = (input) => ({ type: 'response_item', payload: { type: 'custom_tool_call', name: 'exec', input } });
  assert.equal(cardLine(j([...codex, exec('const r = await tools.exec_command({cmd:"sleep 15 && echo \\"ok\\"",yield_time_ms:20000}); text(r);\n')]), 'codex'), '$ sleep 15 && echo "ok"');
  assert.equal(cardLine(j([...codex, exec("await tools.exec_command({ 'cmd': 'git log -1' })")]), 'codex'), '$ git log -1');
  assert.equal(cardLine(j([...codex, exec('await tools.write_stdin({session_id: 3, chars: ""})')]), 'codex'), null);
  assert.equal(cardLine('', 'claude'), null);
});

test('a fork opens a copy of the conversation with its flags', () => {
  assert.equal(forkLine('claude', 'f357aa57', claude.argv), 'claude --dangerously-skip-permissions --resume f357aa57 --fork-session');
  assert.equal(forkLine('codex', '01a2', [...codex.argv, '--yolo']), 'codex fork --yolo 01a2');
  assert.equal(forkLine('claude', null, claude.argv), null);
  assert.equal(forkLine('agy', 'x', agy.argv), null);
});
