// A self-signed certificate for LAN access, made with the system openssl. It names every IPv4 address of
// this Mac and its .local name; a phone trusts it once (install the profile from /jo.crt).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { CONFIG_DIR, lanAddresses } from './config.js';

const DIR = path.join(CONFIG_DIR, 'tls');
export const CERT = path.join(DIR, 'cert.pem');
const KEY = path.join(DIR, 'key.pem');
const NAMES = path.join(DIR, 'names.json');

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

export function ensureCert() {
  const want = wanted();
  let have = null;
  try {
    have = JSON.parse(fs.readFileSync(NAMES, 'utf8'));
  } catch {}
  const covered =
    have && fs.existsSync(CERT) && fs.existsSync(KEY) && want.ip.every((ip) => have.ip.includes(ip)) && want.dns.every((d) => have.dns.includes(d));
  if (!covered) {
    fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
    const ips = [...new Set([...(have?.ip || []), ...want.ip])];
    const dns = [...new Set([...(have?.dns || []), ...want.dns])];
    const san = [...dns.map((d) => `DNS:${d}`), ...ips.map((i) => `IP:${i}`)].join(',');
    // iOS accepts at most 825 days for a server certificate. LibreSSL writes explicit curve parameters
    // unless told otherwise, and TLS clients reject those: name the curve.
    execFileSync('openssl', [
      'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-pkeyopt', 'ec_param_enc:named_curve',
      '-nodes', '-sha256', '-days', '825',
      '-keyout', KEY, '-out', CERT, '-subj', '/CN=Jo',
      '-addext', `subjectAltName=${san}`,
      '-addext', 'basicConstraints=critical,CA:TRUE',
      '-addext', 'keyUsage=critical,digitalSignature,keyCertSign',
      '-addext', 'extendedKeyUsage=serverAuth',
    ], { stdio: 'ignore' });
    fs.chmodSync(KEY, 0o600);
    fs.writeFileSync(NAMES, JSON.stringify({ ip: ips, dns }));
  }
  return { key: fs.readFileSync(KEY), cert: fs.readFileSync(CERT) };
}
