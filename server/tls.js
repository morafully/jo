// LAN access over HTTPS, with certificates made by the system openssl. cert.pem is Jo's own root: a phone trusts it
// once (install the profile from /jo.crt). It signs server.pem, which names every IPv4 address of this Mac and its
// .local name and is signed again when the Mac turns up on a new address; the root stays, so the phone keeps trusting.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { CONFIG_DIR, lanAddresses } from './config.js';

const DIR = path.join(CONFIG_DIR, 'tls');
export const CERT = path.join(DIR, 'cert.pem');
const KEY = path.join(DIR, 'key.pem');
const LEAF = path.join(DIR, 'server.pem');
const LEAF_KEY = path.join(DIR, 'server-key.pem');
const NAMES = path.join(DIR, 'names.json');

// LibreSSL writes explicit curve parameters unless told otherwise, and TLS clients reject those: name the curve.
const EC = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-pkeyopt', 'ec_param_enc:named_curve', '-nodes', '-sha256'];

function wanted() {
  let host = os.hostname().replace(/\.local$/, '');
  try {
    host = execFileSync('scutil', ['--get', 'LocalHostName'], { encoding: 'utf8' }).trim() || host;
  } catch {}
  return {
    dns: ['localhost', `${host}.local`],
    ip: ['127.0.0.1', ...lanAddresses().map((a) => a.address)],
  };
}

export function ensureCert(want = wanted()) {
  let have = null;
  try {
    have = JSON.parse(fs.readFileSync(NAMES, 'utf8'));
  } catch {}
  const root = fs.existsSync(CERT) && fs.existsSync(KEY);
  const covered =
    root && have && fs.existsSync(LEAF) && fs.existsSync(LEAF_KEY) && want.ip.every((ip) => have.ip.includes(ip)) && want.dns.every((d) => have.dns.includes(d));
  if (!covered) {
    fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
    // A root from before server.pem existed also served as the certificate itself; it can still sign, so it stays.
    if (!root) {
      execFileSync('openssl', [
        'req', '-x509', ...EC, '-days', '3650', '-keyout', KEY, '-out', CERT, '-subj', '/CN=Jo',
        '-addext', 'basicConstraints=critical,CA:TRUE',
        '-addext', 'keyUsage=critical,keyCertSign',
      ], { stdio: 'ignore' });
      fs.chmodSync(KEY, 0o600);
    }
    const ips = [...new Set([...(have?.ip || []), ...want.ip])];
    const dns = [...new Set([...(have?.dns || []), ...want.dns])];
    issue({ ip: ips, dns }, LEAF_KEY, LEAF);
    fs.writeFileSync(NAMES, JSON.stringify({ ip: ips, dns }));
  }
  return { key: fs.readFileSync(LEAF_KEY), cert: Buffer.concat([fs.readFileSync(LEAF), fs.readFileSync(CERT)]) };
}

// A server certificate from Jo's root for these names, written to keyOut and certOut: this Mac's own, or the relay's.
export function issue({ ip = [], dns = [] }, keyOut, certOut) {
  const san = [...dns.map((d) => `DNS:${d}`), ...ip.map((i) => `IP:${i}`)].join(',');
  const ext = certOut + '.ext';
  fs.writeFileSync(ext, [
    `subjectAltName=${san}`,
    'basicConstraints=critical,CA:FALSE',
    'keyUsage=critical,digitalSignature',
    'extendedKeyUsage=serverAuth',
    'authorityKeyIdentifier=keyid',
  ].join('\n'));
  const csr = execFileSync('openssl', ['req', '-new', ...EC, '-keyout', keyOut, '-subj', '/CN=Jo server'], { stdio: ['ignore', 'pipe', 'ignore'] });
  // iOS accepts at most 825 days for a server certificate.
  execFileSync('openssl', [
    'x509', '-req', '-CA', CERT, '-CAkey', KEY, '-set_serial', `0x${crypto.randomBytes(8).toString('hex')}`,
    '-days', '825', '-sha256', '-extfile', ext, '-out', certOut,
  ], { input: csr, stdio: ['pipe', 'ignore', 'ignore'] });
  fs.rmSync(ext);
  fs.chmodSync(keyOut, 0o600);
}
