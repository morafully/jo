#!/usr/bin/env node
// jo: open the app, list and start sessions, and manage the background service.
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadConfig, savedConfig, saveConfig, cleanEnv, claudeDirs, CONFIG_DIR, CONFIG_FILE } from '../server/config.js';
import { Hc } from '../server/hc.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LABEL = 'dev.jo.daemon';
const PLIST = path.join(os.homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);
const LOG_DIR = path.join(os.homedir(), 'Library', 'Logs', 'jo');
// The Mac app is named Jo; the command, service and settings keep the project's name.
const APP = path.join(os.homedir(), 'Applications', 'Jo.app');
const BOX_PORT = 17766; // jod on the dev box (jo box), on its own loopback
const uid = process.getuid();

const HELP = `jo — 自用 AI 终端（herdr-core 持有终端，桌面和手机看同一批会话）

  jo                     打开 Jo（服务没起就先起）
  jo ls                  列出会话：状态、AI、分组、标题
  jo new [--cwd 目录] [--after 会话] [命令…]   新开会话，如 jo new claude（--after：放在那个会话正下方）
  jo title <标题>        在 Jo 的终端里给当前会话起名（留空恢复自动标题）
  jo edit <文件>         Jo 终端里的 $EDITOR：在 Jo 的编辑框里改（Claude 里按 Ctrl+G），不在 Jo 里就用 vi
  jo status              服务、herdr-core 和远程访问的状态
  jo pair                手机扫码打开（需先 jo remote …）
  jo remote local|tailscale|lan   远程访问：只本机 / 经 Tailscale / 局域网 HTTPS
  jo relay <ssh 目标> <IP> | off  外网：照 Persona 的做法，经开发机上的中继（Mac 主动连出去）
  jo box <ssh 目标> [名字]     开发机当第二台机器：装上 herdr-core 和 Jo，经中继的下一个端口直连，Mac 睡着也能用
  jo app [设备 UDID]          iPhone App：构建并装到插着线的 iPhone，界面在 App 里（免费 Apple ID 签的 7 天后再跑一次）
  jo notify on <邮箱> | off | test   离开时用飞书卡片叫你
  jo install             装后台服务（登录自启）、Mac App、jo 命令和 Agent hook
  jo uninstall           卸掉后台服务和 Jo 的 Agent hook（终端都在 herdr-core 里，不受影响）
  jo hooks on|off        只写入 / 只移除 Claude、Codex 设置里 Jo 的 hook 条目
  jo hook <agent> <事件> <pid>   Agent 的 hook 调用（读 stdin 的 payload，写当前终端的状态）
  jo restart             重启后台服务
  jo daemon              前台运行服务（launchd 用）`;

async function api(cfg, p, body) {
  const res = await fetch(`http://127.0.0.1:${cfg.port}${p}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { authorization: `Bearer ${cfg.token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || res.statusText);
  return j;
}

// For `jo edit`: the answer comes when the person is done, so no timeout (fetch gives up after 5 minutes).
function waitPost(cfg, p, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port: cfg.port, path: p, method: 'POST', headers: { authorization: `Bearer ${cfg.token}`, 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } }, (res) => {
      let s = '';
      res.setEncoding('utf8');
      res.on('data', (d) => (s += d));
      res.on('end', () => (res.statusCode === 200 ? resolve(JSON.parse(s)) : reject(new Error(s || String(res.statusCode)))));
    });
    req.on('error', reject);
    req.end(data);
  });
}

// One file, at a terminal of Jo's, with a Jo window showing it: edited there. Anything else is vi's.
async function edit(cfg, args) {
  const file = args.length === 1 && !args[0].startsWith('+') ? args[0] : null;
  const id = process.env.HC_TERMINAL_ID;
  if (file && id && process.stdin.isTTY && process.stdout.isTTY) {
    let text = '';
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {}
    process.stdout.write('在 Jo 的编辑框里改：⌘↩ 放回，Esc 不改…\n');
    const r = await waitPost(cfg, '/api/edit', { id, text }).catch(() => ({ fallback: true }));
    if (!r.fallback) {
      if (typeof r.text === 'string') fs.writeFileSync(file, r.text);
      return;
    }
  }
  process.exitCode = spawnSync('vi', args, { stdio: 'inherit' }).status ?? 1;
}

async function up(cfg) {
  try {
    await api(cfg, '/api/state');
    return true;
  } catch {
    return false;
  }
}

async function ensureDaemon(cfg) {
  if (await up(cfg)) return;
  if (fs.existsSync(PLIST)) {
    try {
      execFileSync('launchctl', ['kickstart', `gui/${uid}/${LABEL}`], { stdio: 'ignore' });
    } catch {
      execFileSync('launchctl', ['bootstrap', `gui/${uid}`, PLIST], { stdio: 'ignore' });
    }
  } else {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    const out = fs.openSync(path.join(LOG_DIR, 'daemon.log'), 'a');
    spawn(process.execPath, [path.join(ROOT, 'bin', 'jo.js'), 'daemon'], { detached: true, stdio: ['ignore', out, out], cwd: os.homedir() }).unref();
  }
  for (let i = 0; i < 40; i++) {
    if (await up(cfg)) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`服务没起来，看 ${path.join(LOG_DIR, 'daemon.log')}`);
}

function restart(cfg) {
  if (fs.existsSync(PLIST)) {
    execFileSync('launchctl', ['kickstart', '-k', `gui/${uid}/${LABEL}`], { stdio: 'ignore' });
    return;
  }
  throw new Error('后台服务没装：先 jo install，或自己重启 jo daemon');
}

const STATE_WORD = { working: '运行中', blocked: '等你', done: '完成', idle: '空闲', error: '出错' };

function width(s) {
  let w = 0;
  for (const ch of s) w += /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/.test(ch) ? 2 : 1;
  return w;
}
const pad = (s, n) => s + ' '.repeat(Math.max(0, n - width(s)));

function plist() {
  const node = process.execPath;
  const pathVar = [path.dirname(node), path.join(os.homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin'];
  const env = { PATH: [...new Set(pathVar)].join(':'), HOME: os.homedir(), SHELL: process.env.SHELL || '/bin/zsh', LANG: process.env.LANG || 'en_US.UTF-8' };
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array><string>${esc(node)}</string><string>${esc(path.join(ROOT, 'bin', 'jo.js'))}</string><string>daemon</string></array>
  <key>EnvironmentVariables</key>
  <dict>${Object.entries(env).map(([k, v]) => `<key>${k}</key><string>${esc(v)}</string>`).join('')}</dict>
  <key>WorkingDirectory</key><string>${esc(os.homedir())}</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>5</integer>
  <key>StandardOutPath</key><string>${esc(path.join(LOG_DIR, 'daemon.log'))}</string>
  <key>StandardErrorPath</key><string>${esc(path.join(LOG_DIR, 'daemon.log'))}</string>
</dict>
</plist>
`;
}

function which(bin) {
  try {
    return execFileSync('/bin/zsh', ['-lc', `command -v ${bin}`], { encoding: 'utf8' }).trim().split('\n').pop();
  } catch {
    return null;
  }
}

// The payload an agent pipes to its hook; nothing when run by hand at a prompt.
function stdinText(ms) {
  if (process.stdin.isTTY) return Promise.resolve('');
  return new Promise((resolve) => {
    let s = '';
    const done = () => resolve(s);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (d) => (s += d));
    process.stdin.on('end', done);
    process.stdin.on('error', done);
    setTimeout(done, ms).unref();
  });
}

// Jo's entries in Claude's and Codex's hook settings, next to Otty's and the user's own, which stay.
async function agentHooks(on) {
  const { hookFiles, hookEntries, setHooks, codexHooksEnabled } = await import('../server/hooks.js');
  for (const { agent, file } of hookFiles(claudeDirs()[0])) {
    const r = setHooks(file, on ? hookEntries(agent, process.execPath, path.join(ROOT, 'bin', 'jo.js')) : []);
    const word = { on: '已写入', off: '已移除', unchanged: on ? '已是最新' : '没有 Jo 的条目', none: '没装，跳过' }[r];
    console.log(`${pad(agent === 'claude' ? 'Claude' : 'Codex', 6)} hook  ${word}  ${file}`);
    if (on && agent === 'codex' && r !== 'none' && !codexHooksEnabled()) console.log('       Codex 要在 config.toml 的 [features] 里设 hooks = true 才会运行 hook');
    if (on && agent === 'codex' && r === 'on') console.log('       Codex 下次启动会请你审一次新 hook（Hooks need review）');
  }
}

async function main(argv) {
  const [cmd = 'open', ...rest] = argv;
  if (cmd === 'hook') {
    // On every hook event of every agent session: never a word on stdout (Claude reads it), never a
    // failure, never more than a moment. Outside herdr-core there is nothing to report.
    const at = Date.now();
    if (!process.env.HC_TERMINAL_ID) return;
    setTimeout(() => process.exit(0), 2000).unref();
    try {
      const { runHook } = await import('../server/hooks.js');
      await runHook(rest, { input: await stdinText(1000), at });
    } catch {}
    process.exit(0);
  }
  if (cmd === 'daemon') {
    const { main: daemon } = await import('../server/index.js');
    return daemon();
  }
  if (cmd === 'help' || cmd === '-h' || cmd === '--help') return console.log(HELP);
  const cfg = loadConfig();

  switch (cmd) {
    case 'open': {
      await ensureDaemon(cfg);
      if (fs.existsSync(APP)) execFileSync('open', ['-a', APP]);
      else execFileSync('open', [`http://127.0.0.1:${cfg.port}/#k=${cfg.token}`]);
      return;
    }
    case 'ls': {
      await ensureDaemon(cfg);
      const { sessions } = await api(cfg, '/api/state');
      if (!sessions.length) return console.log('没有会话');
      for (const s of sessions) {
        const st = s.state ? STATE_WORD[s.state] + (s.unread ? '·未看' : '') : s.resumable ? '可恢复' : '';
        console.log([pad(s.id, 6), pad(st, 10), pad(s.agentLabel || '', 7), pad(s.group, 24), s.title].join(' '));
      }
      return;
    }
    case 'new': {
      let cwd = process.cwd();
      const i = rest.indexOf('--cwd');
      if (i >= 0) {
        cwd = path.resolve(rest[i + 1] || '.');
        rest.splice(i, 2);
      }
      let after = null;
      const j = rest.indexOf('--after');
      if (j >= 0) {
        after = rest[j + 1] || null;
        rest.splice(j, 2);
      }
      await ensureDaemon(cfg);
      const r = await api(cfg, '/api/new', { cwd, cmd: rest.join(' '), after });
      console.log(r.id);
      return;
    }
    case 'title': {
      const id = process.env.HC_TERMINAL_ID;
      if (!id) throw new Error('只能在 Jo（herdr-core）的终端里用：找不到 HC_TERMINAL_ID');
      // Straight to the core, so it works even while the service restarts. hc starts a stopped core
      // with its caller's environment, so it gets only the login's variables.
      execFileSync(cfg.hc, ['label', id, `jo.title=${rest.join(' ').trim()}`], { stdio: 'ignore', env: cleanEnv() });
      return;
    }
    case 'edit':
      return edit(cfg, rest);
    case 'status': {
      const ok = await up(cfg);
      console.log(`服务      ${ok ? '运行中' : '没运行'}  http://127.0.0.1:${cfg.port}`);
      console.log(`后台服务  ${fs.existsSync(PLIST) ? '已装（登录自启）' : '没装（jo install）'}`);
      // Over the socket: `hc server status` would start a stopped core with this shell's environment.
      let core = '没运行';
      try {
        const st = await new Hc().call('server.status', {}, { timeout: 3000 });
        core = `herdr-core ${st.version} · ${st.live} 个终端`;
      } catch {}
      console.log(`终端服务  ${core}`);
      console.log(`远程访问  ${cfg.bind}`);
      console.log(`飞书提醒  ${cfg.notify.feishu.enabled ? '开 → ' + cfg.notify.feishu.to : '关'}`);
      // Whether the service holds off sleep right now: some agent works, or did in the last 30 s.
      const awake = ok ? (await api(cfg, '/api/state').catch(() => ({}))).awake : null;
      console.log(`防休眠    ${cfg.awake ? '开' : '关'}${awake?.on ? (awake.active ? ' · 正在阻止休眠' : ' · 现在没在阻止') : ''}`);
      console.log(`配置      ${CONFIG_FILE}`);
      return;
    }
    case 'pair': {
      await ensureDaemon(cfg);
      const p = await api(cfg, '/api/pair');
      if (!p.urls.length) return console.log('远程访问没开：jo remote tailscale（推荐）或 jo remote lan');
      const QR = (await import('qrcode')).default;
      console.log(await QR.toString(p.urls[0].link, { type: 'terminal', small: true }));
      for (const u of p.urls) console.log(`${pad(u.label, 10)} ${u.url}`);
      if (p.urls[0].url.startsWith('https')) console.log(`\n第一次用：手机先打开 ${p.urls[0].url}/jo.crt 装证书，并在 设置 › 通用 › 关于本机 › 证书信任设置 里信任它。`);
      console.log('\n二维码里带着访问令牌，别发给别人。');
      return;
    }
    case 'remote': {
      const mode = rest[0];
      if (!['local', 'lan', 'tailscale'].includes(mode) && !/^\d+\.\d+\.\d+\.\d+$/.test(mode || '')) throw new Error('用法：jo remote local|tailscale|lan|<IP>');
      saveConfig({ ...savedConfig(), bind: mode });
      if (mode === 'lan') console.log('局域网 HTTPS：同网段的人能连上端口，靠令牌和证书挡住；公司网络更推荐 tailscale。');
      if (await up(cfg)) restart(cfg);
      console.log(`远程访问：${mode}${mode === 'local' ? '' : '。jo pair 出二维码'}`);
      return;
    }
    case 'relay': {
      // Off the LAN, as Persona does: a relay on a machine the phone reaches (the dev box running Persona's hub), and
      // this Mac dialing out to it. Deployed over ssh as a systemd user service.
      const saved = savedConfig();
      if (rest[0] === 'off') {
        saveConfig({ ...saved, relay: undefined });
        if (await up(cfg)) restart(cfg);
        return console.log('中继已停用（开发机上的 jo-relay 服务还在，可以 systemctl --user disable --now jo-relay）');
      }
      const [target, ip] = rest;
      if (!target || !/^\d+\.\d+\.\d+\.\d+$/.test(ip || '')) throw new Error('用法：jo relay <ssh 目标> <它的 IP> | off');
      const { ensureCert, issue, CERT } = await import('../server/tls.js');
      ensureCert();
      const dir = path.join(CONFIG_DIR, 'relay');
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      issue({ ip: [ip] }, path.join(dir, 'key.pem'), path.join(dir, 'cert.pem'));
      fs.appendFileSync(path.join(dir, 'cert.pem'), fs.readFileSync(CERT));
      const port = saved.relay?.port || 18767;
      const key = crypto.randomBytes(24).toString('base64url');
      // Jo on the dev box (jo box) keeps its way in.
      const local = saved.box ? { port: saved.box.port, to: BOX_PORT } : undefined;
      fs.writeFileSync(path.join(dir, 'relay.json'), JSON.stringify({ port, key, local }), { mode: 0o600 });
      fs.copyFileSync(path.join(ROOT, 'server', 'relay.js'), path.join(dir, 'relay.js'));
      fs.writeFileSync(path.join(dir, 'jo-relay.service'), [
        '[Unit]', 'Description=Jo relay', '', '[Service]', 'ExecStart=/usr/bin/env node %h/.jo-relay/relay.js %h/.jo-relay',
        'Restart=always', 'RestartSec=3', '', '[Install]', 'WantedBy=default.target', '',
      ].join('\n'));
      const ssh = (cmd) => execFileSync('ssh', ['-o', 'BatchMode=yes', target, cmd], { stdio: 'inherit' });
      ssh('mkdir -p ~/.jo-relay ~/.config/systemd/user && chmod 700 ~/.jo-relay');
      execFileSync('scp', ['-q', '-o', 'BatchMode=yes', ...['relay.js', 'cert.pem', 'key.pem', 'relay.json'].map((f) => path.join(dir, f)), `${target}:.jo-relay/`], { stdio: 'inherit' });
      execFileSync('scp', ['-q', '-o', 'BatchMode=yes', path.join(dir, 'jo-relay.service'), `${target}:.config/systemd/user/`], { stdio: 'inherit' });
      ssh('systemctl --user daemon-reload && systemctl --user enable jo-relay && systemctl --user restart jo-relay');
      saveConfig({ ...saved, relay: { host: ip, port, key } });
      if (await up(cfg)) restart(cfg);
      console.log(`中继：https://${ip}:${port}（手机在公司网络或 VPN 下打开）。jo pair 出二维码`);
      return;
    }
    case 'box': {
      // The dev box as a second machine, as Persona runs a node there: herdr-core and jod of its own, reached through
      // the relay on the port after the Mac's, under the same certificate. It needs no Mac, so it works while the Mac
      // sleeps. Its token is its own: the dev box is shared, and its files must not open this Mac's terminals.
      const saved = savedConfig();
      if (!saved.relay?.host) throw new Error('先 jo relay <ssh 目标> <IP>');
      const [target, name = '开发机'] = rest;
      if (!target) throw new Error('用法：jo box <ssh 目标> [名字]');
      const ssh = (cmd, input) => execFileSync('ssh', ['-o', 'BatchMode=yes', target, cmd], { input, stdio: [input ? 'pipe' : 'ignore', 'pipe', 'inherit'], encoding: input ? undefined : 'utf8' });
      // herdr-core there, put by herdr itself (its Linux build), running after logout. This Mac's core forgets it again:
      // its terminals would show twice on the phone, and on the Mac's own list.
      if (!ssh('test -x ~/.local/bin/hc && echo yes || true').includes('yes')) {
        execFileSync('hc', ['machine', 'add', target, '--install', '--name', 'jo-box'], { stdio: 'inherit' });
        execFileSync('hc', ['machine', 'rm', 'jo-box'], { stdio: 'ignore' });
      }
      const home = ssh('echo $HOME').trim();
      const files = execFileSync('tar', ['--no-mac-metadata', '-czf', '-', '-C', ROOT, 'bin', 'server', 'web', 'package.json', 'node_modules'], { env: { ...process.env, COPYFILE_DISABLE: '1' }, maxBuffer: 1 << 30 });
      ssh('cd ~ && rm -rf .jo-box/bin .jo-box/server .jo-box/web .jo-box/node_modules && mkdir -p .jo-box/config && tar -xzf - -C .jo-box', files);
      const token = saved.box?.token || crypto.randomBytes(24).toString('base64url');
      const conf = { port: BOX_PORT, bind: 'local', token, awake: false, pasteDir: `${home}/.jo-box/paste`, projectsDir: home };
      ssh('umask 077 && cat > ~/.jo-box/config/config.json', JSON.stringify(conf, null, 2));
      ssh('mkdir -p ~/.config/systemd/user && cat > ~/.config/systemd/user/jo-box.service', [
        '[Unit]', 'Description=Jo (this machine)', '', '[Service]', 'Environment=JO_CONFIG_DIR=%h/.jo-box/config',
        'Environment=PATH=%h/.local/bin:/usr/local/bin:/usr/bin:/bin', 'WorkingDirectory=%h', 'ExecStart=/usr/bin/env node %h/.jo-box/bin/jo.js daemon',
        'Restart=always', 'RestartSec=3', '', '[Install]', 'WantedBy=default.target', '',
      ].join('\n'));
      ssh('systemctl --user daemon-reload && systemctl --user enable jo-box && systemctl --user restart jo-box');
      // The relay's way to it: the port after the Mac's link port.
      const port = saved.relay.port + 2;
      const dir = path.join(CONFIG_DIR, 'relay');
      const relay = JSON.parse(fs.readFileSync(path.join(dir, 'relay.json'), 'utf8'));
      fs.writeFileSync(path.join(dir, 'relay.json'), JSON.stringify({ ...relay, local: { port, to: BOX_PORT } }), { mode: 0o600 });
      fs.copyFileSync(path.join(ROOT, 'server', 'relay.js'), path.join(dir, 'relay.js'));
      execFileSync('scp', ['-q', '-o', 'BatchMode=yes', path.join(dir, 'relay.json'), path.join(dir, 'relay.js'), `${target}:.jo-relay/`], { stdio: 'inherit' });
      ssh('systemctl --user restart jo-relay');
      saveConfig({ ...saved, box: { name, url: `https://${saved.relay.host}:${port}`, port, token } });
      console.log(`${name}：https://${saved.relay.host}:${port}（Jo 在那台机器上，Mac 睡着也能用）。jo app 把它加进手机 App`);
      return;
    }
    case 'app': {
      // The iPhone app (ios/), as Persona has one: Jo's page goes inside it, so it opens at once wherever the Mac is.
      // Xcode builds and signs it with this Mac's Apple ID; it goes onto the iPhone on the cable.
      const { VENDOR } = await import('../server/index.js');
      const ios = path.join(ROOT, 'ios');
      const web = path.join(ios, 'build', 'web');
      fs.rmSync(web, { recursive: true, force: true });
      fs.cpSync(path.join(ROOT, 'web'), web, { recursive: true });
      fs.mkdirSync(path.join(web, 'vendor'));
      for (const [name, rel] of Object.entries(VENDOR)) fs.copyFileSync(path.join(ROOT, 'node_modules', rel), path.join(web, 'vendor', name));
      // The team is the OU of the Apple Development certificate Xcode made for the Apple ID.
      let team = null;
      try {
        const pem = execFileSync('security', ['find-certificate', '-c', 'Apple Development', '-p'], { encoding: 'utf8' });
        team = /OU\s*=\s*([A-Z0-9]{10})/.exec(execFileSync('openssl', ['x509', '-noout', '-subject'], { input: pem, encoding: 'utf8' }))?.[1];
      } catch {}
      if (!team) throw new Error('没有 Apple Development 证书：先在 Xcode › Settings › Accounts 登录 Apple ID');
      execFileSync('xcodebuild', [
        '-project', path.join(ios, 'Jo.xcodeproj'), '-target', 'Jo', '-configuration', 'Release', '-sdk', 'iphoneos', '-quiet',
        '-allowProvisioningUpdates', '-allowProvisioningDeviceRegistration', `SYMROOT=${path.join(ios, 'build')}`,
        `DEVELOPMENT_TEAM=${team}`, `PRODUCT_BUNDLE_IDENTIFIER=dev.jo.phone.${team.toLowerCase()}`, 'build',
      ], { stdio: 'inherit' });
      let device = rest[0];
      if (!device) {
        const out = path.join(os.tmpdir(), `jo-devices-${process.pid}.json`);
        execFileSync('xcrun', ['devicectl', 'list', 'devices', '--json-output', out], { stdio: 'ignore' });
        const all = JSON.parse(fs.readFileSync(out, 'utf8')).result.devices;
        fs.rmSync(out, { force: true });
        device = all.find((d) => d.hardwareProperties?.reality === 'physical' && d.hardwareProperties?.deviceType === 'iPhone' && d.connectionProperties?.pairingState === 'paired')?.hardwareProperties.udid;
      }
      if (!device) throw new Error('没找到配对过的 iPhone：用线连上 Mac，在手机上点“信任”');
      execFileSync('xcrun', ['devicectl', 'device', 'install', 'app', '--device', device, path.join(ios, 'build', 'Release-iphoneos', 'Jo.app')], { stdio: 'inherit' });
      // Paired as it comes up: this Mac (the link `jo pair` gives) and the dev box (jo box) go in through the app's
      // environment, off the command line.
      let paired = false;
      try {
        const link = (await api(cfg, '/api/pair')).urls[0]?.link;
        const box = savedConfig().box;
        const machines = [...(link ? [{ name: 'Mac', link }] : []), ...(box ? [{ name: box.name, link: `${box.url}/#k=${box.token}` }] : [])];
        if (machines.length) {
          const env = { ...process.env, DEVICECTL_CHILD_JO_MACHINES: JSON.stringify(machines) };
          execFileSync('xcrun', ['devicectl', 'device', 'process', 'launch', '--device', device, '--terminate-existing', `dev.jo.phone.${team.toLowerCase()}`], { stdio: 'ignore', env });
          paired = true;
        }
      } catch {}
      console.log(paired ? '装好了，已经打开并配好对。' : '装好了。第一次打开前：设置 › 通用 › VPN 与设备管理，信任开发者。打开后扫 jo pair 的二维码。');
      console.log('免费 Apple ID 签的 7 天后失效，到时插上线再跑一次 jo app。');
      return;
    }
    case 'notify': {
      const saved = savedConfig();
      const feishu = { ...(saved.notify?.feishu || {}) };
      if (rest[0] === 'on') {
        if (!rest[1]) throw new Error('用法：jo notify on <飞书邮箱>');
        Object.assign(feishu, { enabled: true, to: rest[1], cli: which('feishu-cli') || 'feishu-cli' });
      } else if (rest[0] === 'off') feishu.enabled = false;
      else if (rest[0] === 'test') {
        const { Notifier } = await import('../server/notify.js');
        const n = new Notifier({ sessions: { on() {} }, config: cfg });
        if (!n.feishu.to) throw new Error('先 jo notify on <邮箱>');
        const out = await n.send({ id: 't0', title: 'Jo 提醒测试', group: 'Jo', state: 'done', agentLabel: 'Claude', msg: '收到这张卡片说明提醒通了。' }, { dryRun: rest[1] === '--dry-run' });
        return console.log(out.trim() || '已发送');
      } else throw new Error('用法：jo notify on <邮箱> | off | test');
      saveConfig({ ...saved, notify: { ...(saved.notify || {}), feishu } });
      if (await up(cfg)) restart(cfg);
      console.log(`飞书提醒：${feishu.enabled ? '开 → ' + feishu.to : '关'}`);
      return;
    }
    case 'install': {
      fs.mkdirSync(path.dirname(PLIST), { recursive: true });
      fs.mkdirSync(LOG_DIR, { recursive: true });
      fs.writeFileSync(PLIST, plist());
      try {
        execFileSync('launchctl', ['bootout', `gui/${uid}/${LABEL}`], { stdio: 'ignore' });
      } catch {}
      // A daemon started by hand would hold the port; launchd takes over from here.
      try {
        execFileSync('pkill', ['-f', `${path.join(ROOT, 'bin', 'jo.js')} daemon`], { stdio: 'ignore' });
      } catch {}
      execFileSync('launchctl', ['bootstrap', `gui/${uid}`, PLIST]);
      console.log(`后台服务  ${PLIST}`);
      execFileSync(path.join(ROOT, 'mac', 'build.sh'), [APP], { stdio: 'inherit' });
      console.log(`Mac App   ${APP}`);
      const link = path.join(os.homedir(), '.local', 'bin', 'jo');
      try {
        if (fs.lstatSync(link).isSymbolicLink()) fs.unlinkSync(link);
      } catch {}
      if (!fs.existsSync(link)) fs.symlinkSync(path.join(ROOT, 'bin', 'jo.js'), link);
      console.log(`命令      ${link}`);
      await agentHooks(true);
      await ensureDaemon(cfg);
      console.log('好了：jo 打开');
      return;
    }
    case 'hooks': {
      if (rest[0] !== 'on' && rest[0] !== 'off') throw new Error('用法：jo hooks on|off');
      await agentHooks(rest[0] === 'on');
      return;
    }
    case 'uninstall': {
      try {
        execFileSync('launchctl', ['bootout', `gui/${uid}/${LABEL}`], { stdio: 'ignore' });
      } catch {}
      if (fs.existsSync(PLIST)) fs.unlinkSync(PLIST);
      await agentHooks(false);
      console.log('后台服务和 Jo 的 hook 已卸。终端在 herdr-core 里照常运行；Mac App、配置和别的 hook 没动。');
      return;
    }
    case 'restart':
      restart(cfg);
      await ensureDaemon(cfg);
      console.log('已重启');
      return;
    default:
      console.log(HELP);
      process.exitCode = 2;
  }
}

main(process.argv.slice(2)).catch((e) => {
  console.error(`jo: ${e.message}`);
  process.exit(1);
});
