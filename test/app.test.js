import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { cors, originOk } from '../server/index.js';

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
