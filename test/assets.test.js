import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import { Assets } from '../server/assets.js';

// A page folder like web/, a vendor module and font beside it, and jod's way of answering for them.
function site() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jo-assets-'));
  const web = path.join(dir, 'web');
  fs.mkdirSync(web);
  fs.writeFileSync(path.join(web, 'index.html'), '<!doctype html>\n<head>\n<script>early()</script>\n<link rel="stylesheet" href="/style.css">\n<link rel="preload" as="font" crossorigin href="/vendor/f.woff2">\n</head>\n<script type="module" src="/app.js"></script>\n');
  fs.writeFileSync(path.join(web, 'style.css'), `@font-face { src: url('/vendor/f.woff2'); }\n${'body { color: red; }\n'.repeat(100)}`);
  fs.writeFileSync(path.join(web, 'app.js'), `import { x } from '/vendor/lib.mjs';\n${'console.log(x);\n'.repeat(200)}`);
  fs.writeFileSync(path.join(dir, 'lib.mjs'), 'export const x = 1;\n');
  fs.writeFileSync(path.join(dir, 'f.woff2'), Buffer.alloc(3000, 7));
  const assets = new Assets(web, { 'lib.mjs': path.join(dir, 'lib.mjs'), 'f.woff2': path.join(dir, 'f.woff2') });
  const srv = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (!assets.send(req, res, assets.resolve(url.pathname), url.searchParams.get('v'))) res.writeHead(404).end();
  });
  return { dir, web, srv, port: () => srv.address().port };
}

const get = (port, p, headers = {}) =>
  new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: p, headers }, (res) => {
      const chunks = [];
      res.on('data', (d) => chunks.push(d));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });

test('The page names every module, stylesheet and font by version; those are kept for good, the page is asked again', async () => {
  const s = site();
  await new Promise((r) => s.srv.listen(0, '127.0.0.1', r));
  try {
    const page = await get(s.port(), '/');
    const html = page.body.toString();
    assert.equal(page.headers['cache-control'], 'no-cache');
    const map = JSON.parse(/<script type="importmap">(.*?)<\/script>/.exec(html)[1]).imports;
    assert.match(map['/vendor/lib.mjs'], /^\/vendor\/lib\.mjs\?v=[\w-]{12}$/);
    assert.match(html, new RegExp(`<link rel="modulepreload" href="${map['/vendor/lib.mjs'].replace(/[?]/g, '\\?')}">`));
    // The map comes first, before anything loads a module; the early script stays ahead of it.
    assert.ok(html.indexOf('early()') < html.indexOf('importmap') && html.indexOf('importmap') < html.indexOf('stylesheet'));
    const css = /href="(\/style\.css\?v=[^"]+)"/.exec(html)[1];
    assert.match(html, /<script type="module" src="\/app\.js\?v=[\w-]{12}">/);
    const st = await get(s.port(), css);
    assert.equal(st.headers['cache-control'], 'public, max-age=31536000, immutable');
    // The font inside the stylesheet, and the one the page fetches early, are the same address.
    const font = /url\('(\/vendor\/f\.woff2\?v=[^']+)'\)/.exec(st.body.toString())[1];
    assert.ok(html.includes(`href="${font}"`));
    assert.equal((await get(s.port(), font)).headers['cache-control'], 'public, max-age=31536000, immutable');
    // An old version, or none, is answered with what there is now, and not kept.
    assert.equal((await get(s.port(), '/style.css?v=old')).headers['cache-control'], 'no-cache');
  } finally {
    s.srv.close();
  }
});

test('Text goes gzipped to a browser that takes it, and a 304 answers one that has it', async () => {
  const s = site();
  await new Promise((r) => s.srv.listen(0, '127.0.0.1', r));
  try {
    const plain = await get(s.port(), '/app.js');
    const gz = await get(s.port(), '/app.js', { 'accept-encoding': 'gzip, deflate' });
    assert.equal(gz.headers['content-encoding'], 'gzip');
    assert.equal(gz.headers.vary, 'accept-encoding');
    assert.ok(gz.body.length < plain.body.length / 5);
    assert.deepEqual(zlib.gunzipSync(gz.body), plain.body);
    assert.notEqual(gz.headers.etag, plain.headers.etag);
    const again = await get(s.port(), '/app.js', { 'accept-encoding': 'gzip', 'if-none-match': gz.headers.etag });
    assert.equal(again.status, 304);
    assert.equal(again.body.length, 0);
    // Fonts are packed already.
    assert.equal((await get(s.port(), '/vendor/f.woff2', { 'accept-encoding': 'gzip' })).headers['content-encoding'], undefined);
    assert.equal((await get(s.port(), '/../etc/passwd')).status, 404);
    assert.equal((await get(s.port(), '/vendor/nope.mjs')).status, 404);
  } finally {
    s.srv.close();
  }
});

test('An edit to a file shows at the next load, in the file and in the versions the page and stylesheet give', async () => {
  const s = site();
  await new Promise((r) => s.srv.listen(0, '127.0.0.1', r));
  try {
    const before = (await get(s.port(), '/')).body.toString();
    const css = (await get(s.port(), '/style.css')).body.toString();
    fs.writeFileSync(path.join(s.dir, 'f.woff2'), Buffer.alloc(3001, 8));
    fs.appendFileSync(path.join(s.dir, 'lib.mjs'), 'export const y = 2;\n');
    const after = (await get(s.port(), '/')).body.toString();
    assert.notEqual(after, before);
    assert.notEqual((await get(s.port(), '/style.css')).body.toString(), css);
    assert.match((await get(s.port(), '/vendor/lib.mjs')).body.toString(), /y = 2/);
  } finally {
    s.srv.close();
  }
});
