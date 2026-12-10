import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import { cors, originOk, near, json } from '../server/index.js';

// What jod answers a request with these headers: status and the CORS headers it set.
function ask(method, headers) {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => cors(req, res) || res.end('ok')).listen(0, '127.0.0.1', () => {
      const req = http.request({ host: '127.0.0.1', port: srv.address().port, method, path: '/api/state', headers }, (res) => {
        res.resume();
        res.on('end', () => (srv.close(), resolve({ status: res.statusCode, allow: res.headers['access-control-allow-origin'], hdrs: res.headers['access-control-allow-headers'] })));
      });
      req.on('error', (e) => (srv.close(), reject(e)));
      req.end();
    });
  });
}

test("The iPhone app's page, from inside the app, may drive jod; another site's may not", () => {
  const req = (origin) => ({ headers: { origin, host: '10.0.0.2:18767' } });
  assert.equal(originOk(req('jo://app')), true);
  assert.equal(originOk(req('https://10.0.0.2:18767')), true);
  assert.equal(originOk(req('https://evil.example')), false);
});

test("The app's preflight is answered, and only the app's origin may read the answers", async () => {
  const pre = await ask('OPTIONS', { origin: 'jo://app', 'access-control-request-headers': 'authorization' });
  assert.equal(pre.status, 204);
  assert.equal(pre.allow, 'jo://app');
  assert.match(pre.hdrs, /authorization/);
  const get = await ask('GET', { origin: 'jo://app' });
  assert.equal(get.status, 200);
  assert.equal(get.allow, 'jo://app');
  const other = await ask('GET', { origin: 'https://evil.example' });
  assert.equal(other.allow, undefined);
});

test("Sockets are compressed for every page but one on this Mac: through the relay, the dev box's or the LAN", () => {
  const req = (host, remotePort = 50000) => ({ headers: { host }, socket: { remotePort } });
  assert.equal(near(req('127.0.0.1:7766'), true), true);
  assert.equal(near(req('localhost:7766'), true), true);
  // This Mac's end of the relay connects to the loopback port; the phone named the relay.
  assert.equal(near(req('127.0.0.1:7766', 51234), true, new Set([51234])), false);
  assert.equal(near(req('10.0.0.2:18767'), true), false);
  // The dev box's Jo, reached through the relay's port for it.
  assert.equal(near(req('10.0.0.2:18769'), true), false);
  // The LAN or Tailscale listener.
  assert.equal(near(req('127.0.0.1:7767'), false), false);
});

test('A large answer goes gzipped to a client that takes it; a small one, or to one that does not, as it is', async () => {
  const big = { sessions: Array.from({ length: 50 }, (_, i) => ({ id: `t${i}`, title: '会话标题'.repeat(5) })) };
  const srv = http.createServer((req, res) => json(res, 200, req.url === '/big' ? big : { ok: true })).listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const get = (p, headers) => new Promise((resolve) => http.get({ host: '127.0.0.1', port: srv.address().port, path: p, headers }, (res) => {
    const chunks = [];
    res.on('data', (d) => chunks.push(d));
    res.on('end', () => resolve({ enc: res.headers['content-encoding'], body: Buffer.concat(chunks) }));
  }));
  try {
    const gz = await get('/big', { 'accept-encoding': 'gzip, deflate, br' });
    assert.equal(gz.enc, 'gzip');
    assert.deepEqual(JSON.parse(zlib.gunzipSync(gz.body)), big);
    const plain = await get('/big', {});
    assert.equal(plain.enc, undefined);
    assert.ok(gz.body.length < plain.body.length / 4);
    assert.equal((await get('/small', { 'accept-encoding': 'gzip' })).enc, undefined);
  } finally {
    srv.close();
  }
});
