// ~/.config/jo/config.json (mode 0600): port, where to listen, the access token and switches.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';

const home = os.homedir();
export const CONFIG_DIR = process.env.JO_CONFIG_DIR || path.join(home, '.config', 'jo');
export const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

export const DEFAULTS = {
  port: 7766,
  // local: 127.0.0.1 only. lan: also every interface, over HTTPS with a generated certificate.
  // tailscale: also the Tailscale address (WireGuard already encrypts it). Or a literal IP.
  bind: 'local',
  token: '',
  autoResume: true,
  // Keep the Mac from idle sleep while any agent is working (caffeinate -i).
  awake: true,
  hc: path.join(home, '.local', 'bin', 'hc'),
  pasteDir: path.join(home, 'Library', 'Caches', 'jo', 'paste'),
  projectsDir: path.join(home, 'Projects'),
  notify: {
    // Feishu cards when an agent needs you and no Jo window is in front. Off until turned on.
    feishu: { enabled: false, to: '', cli: 'feishu-cli', delaySeconds: 20 },
  },
};

function merge(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over || {})) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' ? merge(base[k], v) : v;
  }
  return out;
}

export function loadConfig() {
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch (e) {
    if (e.code !== 'ENOENT') throw new Error(`${CONFIG_FILE}: ${e.message}`);
  }
  const cfg = merge(DEFAULTS, saved);
  if (!cfg.token) {
    cfg.token = crypto.randomBytes(24).toString('base64url');
    saveConfig({ ...saved, token: cfg.token });
  }
  return cfg;
}

export function saveConfig(saved) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  const tmp = CONFIG_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(saved, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, CONFIG_FILE);
}

export function savedConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch {
    return {};
  }
}

// Where Claude Code writes sessions/<pid>.json: $CLAUDE_CONFIG_DIR from the login shell, else ~/.claude.
export function claudeDirs() {
  const dirs = [];
  if (process.env.CLAUDE_CONFIG_DIR) dirs.push(process.env.CLAUDE_CONFIG_DIR);
  try {
    const shell = process.env.SHELL || '/bin/zsh';
    const out = execFileSync(shell, ['-lc', 'printf %s "$CLAUDE_CONFIG_DIR"'], { timeout: 5000, encoding: 'utf8', env: cleanEnv() });
    if (out) dirs.push(out.trim());
  } catch {}
  dirs.push(path.join(home, '.claude'));
  return [...new Set(dirs)];
}

// Only the login's own variables (as herdr-core's restart-core.sh does): a core started from inside an
// agent or another terminal must not hand that agent's markers (CLAUDE_CODE_*, OTTY_*) to every shell.
const KEEP = [
  'PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'TMPDIR', 'LANG', 'LC_ALL', 'LC_CTYPE', 'SSH_AUTH_SOCK',
  'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME', 'XDG_RUNTIME_DIR', 'HC_SESSION', 'HC_SOCKET',
];
export function cleanEnv(extra = {}) {
  const env = {};
  for (const k of KEEP) if (process.env[k]) env[k] = process.env[k];
  env.PATH = [path.join(home, '.local', 'bin'), env.PATH || '/usr/bin:/bin:/usr/sbin:/sbin'].join(':');
  env.LANG ||= 'en_US.UTF-8';
  return { ...env, ...extra };
}

export function startCore(hcBin) {
  return new Promise((resolve, reject) => {
    const p = spawn(hcBin, ['server', 'start', '--json'], { env: cleanEnv(), cwd: home, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (out += d));
    p.on('error', reject);
    p.on('exit', (code) => (code === 0 ? resolve(out) : reject(new Error(`hc server start: ${out.trim()}`))));
  });
}

// Addresses a phone can reach: Wi-Fi/Ethernet first, Tailscale marked; VM bridges and VPN tunnels left out.
export function lanAddresses(ifaces = os.networkInterfaces()) {
  const out = [];
  for (const [name, addrs] of Object.entries(ifaces)) {
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      // Tailscale's address is on its own tunnel (utun); a Wi-Fi or Ethernet port (en*) on a network that numbers
      // its hosts from the same 100.64/10 block, as some company networks do, is not it.
      const tailscale = !name.startsWith('en') && /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(a.address);
      if (!tailscale && /^(bridge|vmnet|vboxnet|docker|utun|llw|awdl|anpi|ap)\d*/.test(name)) continue;
      out.push({ name, address: a.address, tailscale });
    }
  }
  return out.sort((a, b) => Number(!a.name.startsWith('en')) - Number(!b.name.startsWith('en')));
}
