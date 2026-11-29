// Drives a core the way Persona's node drives its "Herdr App" (herdr-core) engine, per Persona's
// docs/integrations/herdr-core.md, and checks that Jo sees the same terminals.
// Usage: HC_SESSION=<a test session> node scripts/persona-compat.mjs <jo url> <token> <claude terminal>
// Use an owned test instance (HC_SESSION=…); it sends one prompt and opens and closes one terminal.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Hc } from '../server/hc.js';

const [base, token, claudeTerm] = process.argv.slice(2);
const hc = new Hc();
const jo = async () =>
  (await (await fetch(`${base}/api/state`, { headers: { authorization: `Bearer ${token}` } })).json()).sessions;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (name, cond, detail = '') => console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`);

// 1. List panes: local, live terminals; the agent from status.app, else argv[0].
const { terminals } = await hc.call('terminal.list', {});
const local = terminals.filter((t) => !t.address.includes('/') && t.state === 'live');
const t = await hc.call('terminal.get', { terminal: claudeTerm });
ok('agent type from status.app', t.status?.app === 'claude-code', t.status?.app);

// 2. Map pane to session: foreground pid → sessions/<pid>.json.
const dirs = [process.env.CLAUDE_CONFIG_DIR, path.join(os.homedir(), '.config/claude'), path.join(os.homedir(), '.claude')].filter(Boolean);
const sid = dirs.map((d) => path.join(d, 'sessions', `${t.foreground.pid}.json`)).filter((f) => fs.existsSync(f)).map((f) => JSON.parse(fs.readFileSync(f, 'utf8')).sessionId)[0];
ok('session id from sessions/<pid>.json', Boolean(sid), sid);
ok('Jo keeps the same id for resuming', (t.labels['jo.resume'] || '').includes(sid));

// 3. Read screen: plain text, current screen.
const screen = await hc.call('terminal.read', { terminal: claudeTerm, lines: 0 });
ok('read screen', screen.text.includes('❯'));

// 4. Send message: terminal.send pastes and presses Enter; Jo shows the turn.
await hc.call('terminal.send', { terminal: claudeTerm, text: '只回复四个字：Persona 好' }, { timeout: 30000 });
let sawWorking = false;
for (let i = 0; i < 40; i++) {
  const row = (await jo()).find((s) => s.id === claudeTerm);
  if (row?.state === 'working') sawWorking = true;
  if (sawWorking && row?.state === 'done') break;
  await wait(500);
}
const after = (await jo()).find((s) => s.id === claudeTerm);
ok('Jo shows the turn Persona started', sawWorking && after.state === 'done', `${after.state}${after.unread ? ' (unread)' : ''}`);
ok('the reply is on screen', (await hc.call('terminal.read', { terminal: claudeTerm, lines: 0 })).text.includes('Persona'));

// 5. Create the way Persona's Launcher does without a Herdr App layout document: the machine's shell,
// keep, no parent, the app's terminal identity and herdr.seen.
const made = await hc.call('terminal.run', {
  argv: [],
  cwd: os.homedir(),
  keep: true,
  no_parent: true,
  env: { TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'ghostty' },
  labels: { 'herdr.seen': '0' },
});
await wait(800);
ok('a Persona-made terminal shows in Jo', (await jo()).some((s) => s.id === made.address), made.address);

// 6. Close the way Persona does: ctrl+c twice, then terminal.kill.
await hc.call('terminal.keys', { terminal: made.address, keys: ['ctrl+c'] }, { timeout: 10000 });
await hc.call('terminal.keys', { terminal: made.address, keys: ['ctrl+c'] }, { timeout: 10000 });
const killed = await hc.call('terminal.kill', { terminal: made.address }, { timeout: 10000 });
await wait(800);
ok('a Persona-closed terminal leaves Jo', killed.state === 'finished' && !(await jo()).some((s) => s.id === made.address));
await hc.call('terminal.rm', { terminal: made.address }).catch(() => {});
console.log(`${local.length} local live terminals seen`);
