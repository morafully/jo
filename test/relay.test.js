import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { WebSocketServer, WebSocket } from 'ws';

process.env.JO_CONFIG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'jo-relay-'));
const { ensureCert, issue, CERT } = await import('../server/tls.js');
const { serve, link } = await import('../server/relay.js');

// A relay on this machine, as on the dev box, and a stand-in for jod behind this Mac's end of the link.
async function setup(key, macKey = key) {
  ensureCert({ dns: ['localhost'], ip: ['127.0.0.1'] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jo-relay-box-'));
  issue({ ip: ['127.0.0.1'] }, path.join(dir, 'key.pem'), path.join(dir, 'cert.pem'));
  const port = 20000 + Math.floor(Math.random() * 20000);
  fs.writeFileSync(path.join(dir, 'relay.json'), JSON.stringify({ port, key }));
  const jod = http.createServer((req, res) => res.end(`jod ${req.url} ${req.headers.host}`));
  new WebSocketServer({ server: jod }).on('connection', (ws) => ws.on('message', (m) => ws.send(`echo ${m}`)));
  await new Promise((r) => jod.listen(0, '127.0.0.1', r));
  const ca = fs.readFileSync(CERT);
  const quiet = () => {};
  const stops = [serve(dir, quiet), link({ host: '127.0.0.1', port, key: macKey, ca }, jod.address().port, quiet)];
  return { port, ca, stop: () => (stops.forEach((s) => s()), jod.closeAllConnections(), jod.close()) };
}

// What a phone that trusts only Jo's root gets from the relay.
const get = (port, ca, p) =>
  new Promise((resolve, reject) => {
    https.get({ host: '127.0.0.1', port, path: p, ca, agent: false }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve(body));
    }).on('error', reject);
  });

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
    assert.equal(await until(() => get(r.port, r.ca, '/api/state')), `jod /api/state 127.0.0.1:${r.port}`);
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

test('A Mac without the relay key gets no phones', async () => {
  const r = await setup('k-right', 'k-wrong');
  try {
    await new Promise((ok) => setTimeout(ok, 500));
    await assert.rejects(get(r.port, r.ca, '/'));
  } finally {
    r.stop();
  }
});
