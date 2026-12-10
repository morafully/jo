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
    // A relay that takes connections dialed ahead says so first; this Mac dials none, so the phone waits on OPEN.
    assert.match(opened, /^HI spare\nOPEN /);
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

test('A phone takes a connection the Mac dialed ahead: GO, then its own bytes, with no OPEN on the control line', async () => {
  const r = await setup('k-right', null);
  try {
    const mac = tls.connect({ host: '127.0.0.1', port: r.port + 1, ca: r.ca }, () => mac.write('LINK k-right\n'));
    let said = '';
    mac.setEncoding('utf8');
    mac.on('data', (d) => (said += d));
    await until(() => assert.match(said, /^HI spare\n/));
    const spare = tls.connect({ host: '127.0.0.1', port: r.port + 1, ca: r.ca }, () => spare.write('SPARE k-right\n'));
    let got = '';
    spare.on('data', (d) => (got += d));
    await new Promise((ok) => setTimeout(ok, 100));
    const asked = answer(r.port, r.ca, '/x');
    await until(() => assert.match(got, /^GO\nGET \/x HTTP\/1\.1\r\n/));
    spare.write('HTTP/1.1 200 OK\r\ncontent-length: 5\r\nconnection: close\r\n\r\nahead');
    assert.equal((await asked).body, 'ahead');
    assert.equal(said, 'HI spare\n');
    mac.destroy();
    spare.destroy();
  } finally {
    r.stop();
  }
});

test('Phones get through whether the Mac has connections ready or not, and after the relay lets old ones go', async () => {
  const r = await setup('k-right', 'k-right', { fresh: 300 });
  try {
    await until(async () => assert.equal((await answer(r.port, r.ca, '/api/state')).status, 200));
    // More at once than the Mac keeps ready: the rest go by OPEN and PIPE.
    const many = await Promise.all(Array.from({ length: 10 }, (_, i) => get(r.port, r.ca, `/n${i}`)));
    many.forEach((b, i) => assert.equal(b, `jod /n${i} 127.0.0.1:${r.port}`));
    // Spares older than `fresh` are let go and dialed again; a phone still gets through on a new one.
    await new Promise((ok) => setTimeout(ok, 900));
    assert.equal(await get(r.port, r.ca, '/later'), `jod /later 127.0.0.1:${r.port}`);
    const ws = new WebSocket(`wss://127.0.0.1:${r.port}/term?k=x`, { ca: r.ca });
    await new Promise((ok, no) => (ws.on('open', ok), ws.on('error', no)));
    ws.send('hi');
    assert.equal(String(await new Promise((ok) => ws.once('message', ok))), 'echo hi');
    ws.close();
  } finally {
    r.stop();
  }
});

test('A relay of the older kind (no HI) still gets every phone through by OPEN and PIPE, and no spare is dialed', async () => {
  ensureCert({ dns: ['localhost'], ip: ['127.0.0.1'] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jo-relay-old-'));
  issue({ ip: ['127.0.0.1'] }, path.join(dir, 'key.pem'), path.join(dir, 'cert.pem'));
  const creds = { key: fs.readFileSync(path.join(dir, 'key.pem')), cert: fs.readFileSync(path.join(dir, 'cert.pem')) };
  const jod = http.createServer((req, res) => res.end(`jod ${req.url}`));
  await new Promise((ok) => jod.listen(0, '127.0.0.1', ok));
  const lines = [];
  let control = null;
  const pipes = [];
  const old = tls.createServer(creds, (sock) => {
    sock.once('data', (d) => {
      const line = String(d).split('\n')[0];
      lines.push(line.split(' ')[0]);
      if (line.startsWith('LINK')) control = sock;
      else pipes.push(sock);
    });
  });
  await new Promise((ok) => old.listen(0, '127.0.0.1', ok));
  const port = old.address().port - 1;
  const stop = link({ host: '127.0.0.1', port, key: 'k', ca: fs.readFileSync(CERT) }, jod.address().port, () => {});
  try {
    await until(() => assert.ok(control));
    control.write('OPEN abc\n');
    await until(() => assert.equal(pipes.length, 1));
    pipes[0].write('GET /old HTTP/1.1\r\nhost: x\r\nconnection: close\r\n\r\n');
    const reply = await new Promise((ok) => {
      let b = '';
      pipes[0].on('data', (d) => (b += d));
      pipes[0].on('end', () => ok(b));
    });
    assert.match(reply, /jod \/old$/);
    assert.deepEqual(lines, ['LINK', 'PIPE']);
  } finally {
    stop();
    old.close();
    jod.closeAllConnections();
    jod.close();
  }
});
