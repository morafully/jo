import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import { WebSocketServer, WebSocket } from 'ws';

process.env.JO_CONFIG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'jo-relay-'));
const { ensureCert, issue, CERT } = await import('../server/tls.js');
const { serve, link } = await import('../server/relay.js');

// A relay on this machine, as on the dev box, and a stand-in for jod behind this Mac's end of the link.
async function setup(key, macKey = key, opts, local = false) {
  ensureCert({ dns: ['localhost'], ip: ['127.0.0.1'] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jo-relay-box-'));
  issue({ ip: ['127.0.0.1'] }, path.join(dir, 'key.pem'), path.join(dir, 'cert.pem'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  fs.writeFileSync(path.join(dir, 'relay.json'), JSON.stringify({ port, key }));
  const jod = http.createServer((req, res) => res.end(`jod ${req.url} ${req.headers.host}`));
  new WebSocketServer({ server: jod }).on('connection', (ws) => ws.on('message', (m) => ws.send(`echo ${m}`)));
  await new Promise((r) => jod.listen(0, '127.0.0.1', r));
  if (local) fs.writeFileSync(path.join(dir, 'relay.json'), JSON.stringify({ port, key, local: { port: port + 2, to: jod.address().port } }));
  const ca = fs.readFileSync(CERT);
  const quiet = () => {};
  const stops = [serve(dir, quiet, opts), ...(macKey ? [link({ host: '127.0.0.1', port, key: macKey, ca }, jod.address().port, quiet)] : [])];
  return { port, ca, stop: () => (stops.forEach((s) => s()), jod.closeAllConnections(), jod.close()) };
}

// What a phone that trusts only Jo's root gets from the relay: the body, and the status and headers beside it.
const answer = (port, ca, p, headers = {}) =>
  new Promise((resolve, reject) => {
    https.get({ host: '127.0.0.1', port, path: p, ca, agent: false, headers }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    }).on('error', reject);
  });
const get = async (port, ca, p) => (await answer(port, ca, p)).body;

async function until(fn) {
  for (let i = 0; i < 40; i++) {
    try {
      return await fn();
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  return fn();
}

test('A phone reaches jod through the relay, pages and live sockets alike', async () => {
  const r = await setup('k-right');
  try {
    // Until the Mac has linked, the relay answers for it.
    const linked = async () => {
      const a = await answer(r.port, r.ca, '/api/state');
      if (a.status !== 200) throw new Error(`not linked yet: ${a.status}`);
      return a.body;
    };
    assert.equal(await until(linked), `jod /api/state 127.0.0.1:${r.port}`);
    assert.equal(await get(r.port, r.ca, '/app.js'), `jod /app.js 127.0.0.1:${r.port}`);
    const ws = new WebSocket(`wss://127.0.0.1:${r.port}/term?k=x`, { ca: r.ca });
    await new Promise((ok, no) => (ws.on('open', ok), ws.on('error', no)));
    ws.send('hi');
    assert.equal(String(await new Promise((ok) => ws.once('message', ok))), 'echo hi');
    ws.close();
  } finally {
    r.stop();
  }
});

test('A Mac without the relay key gets no phones: they hear from the relay that the Mac is away', async () => {
  const r = await setup('k-right', 'k-wrong');
  try {
    await new Promise((ok) => setTimeout(ok, 500));
    const a = await answer(r.port, r.ca, '/api/state', { origin: 'jo://app' });
    assert.equal(a.status, 503);
    assert.equal(JSON.parse(a.body).kind, 'mac_offline');
    assert.equal(a.headers['access-control-allow-origin'], 'jo://app');
  } finally {
    r.stop();
  }
});

test('A Mac that stops answering (asleep, lid closed) counts as away once it has been silent too long', async () => {
  const r = await setup('k-right', null, { silent: 300 });
  try {
    // A Mac that links, then says nothing more: what a sleeping one looks like from the dev box.
    const mac = tls.connect({ host: '127.0.0.1', port: r.port + 1, ca: r.ca }, () => mac.write('LINK k-right\n'));
    mac.on('error', () => {});
    await new Promise((ok) => setTimeout(ok, 150));
    const asked = answer(r.port, r.ca, '/');
    let opened = '';
    mac.on('data', (d) => (opened += d));
    await new Promise((ok) => setTimeout(ok, 700));
    assert.match(opened, /^OPEN /);
    assert.equal(mac.destroyed || mac.readableEnded, true);
    assert.equal((await answer(r.port, r.ca, '/')).status, 503);
    mac.destroy();
    asked.catch(() => {});
  } finally {
    r.stop();
  }
});

test("The dev box's own Jo answers on the next port, with no Mac linked", async () => {
  const r = await setup('k-right', null, undefined, true);
  try {
    const a = await until(() => answer(r.port + 2, r.ca, '/api/state'));
    assert.equal(a.body, `jod /api/state 127.0.0.1:${r.port + 2}`);
    assert.equal((await answer(r.port, r.ca, '/')).status, 503);
  } finally {
    r.stop();
  }
});
