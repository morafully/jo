import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import tls from 'node:tls';
import { X509Certificate } from 'node:crypto';
import { execFileSync } from 'node:child_process';

process.env.JO_CONFIG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'jo-tls-'));
const DIR = path.join(process.env.JO_CONFIG_DIR, 'tls');
const { ensureCert, CERT } = await import('../server/tls.js');

// What a phone that trusts only `ca` sees when it opens https://127.0.0.1.
function connect(creds, ca) {
  return new Promise((resolve, reject) => {
    const srv = tls.createServer(creds, (s) => s.end()).listen(0, '127.0.0.1', () => {
      const c = tls.connect({ host: '127.0.0.1', port: srv.address().port, ca }, () => {
        c.destroy();
        srv.close();
        resolve(c.authorized);
      });
      c.on('error', (e) => (srv.close(), reject(e)));
    });
  });
}

test('A new address gets a new server certificate from the root the phone already trusts', async () => {
  fs.rmSync(DIR, { recursive: true, force: true });
  const want = { dns: ['localhost'], ip: ['127.0.0.1'] };
  const root = (ensureCert(want), fs.readFileSync(CERT));
  assert.equal(await connect(ensureCert(want), root), true);

  const creds = ensureCert({ dns: want.dns, ip: [...want.ip, '10.9.8.7'] });
  assert.deepEqual(fs.readFileSync(CERT), root);
  assert.match(new X509Certificate(creds.cert).subjectAltName, /IP Address:10\.9\.8\.7/);
  assert.equal(await connect(creds, root), true);
});

test('A root made before server.pem, which phones already trust, signs from now on', async () => {
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR, { recursive: true });
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-pkeyopt', 'ec_param_enc:named_curve',
    '-nodes', '-sha256', '-days', '825', '-keyout', path.join(DIR, 'key.pem'), '-out', CERT, '-subj', '/CN=Jo',
    '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1',
    '-addext', 'basicConstraints=critical,CA:TRUE',
    '-addext', 'keyUsage=critical,digitalSignature,keyCertSign',
    '-addext', 'extendedKeyUsage=serverAuth',
  ], { stdio: 'ignore' });
  fs.writeFileSync(path.join(DIR, 'names.json'), JSON.stringify({ ip: ['127.0.0.1'], dns: ['localhost'] }));
  const root = fs.readFileSync(CERT);

  const creds = ensureCert({ dns: ['localhost'], ip: ['127.0.0.1', '10.9.8.7'] });
  assert.deepEqual(fs.readFileSync(CERT), root);
  assert.equal(await connect(creds, root), true);
});
