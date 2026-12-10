// The page's files as jod sends them: compressed once, and named by their content so a browser keeps them. index.html
// is asked for each time (a 304 while unchanged) and names every module, stylesheet and font by its version (?v=); a
// file asked for by its current version is kept for good, so a page opened again loads nothing but index.html. An
// edit to web/ shows at the next load, as before: a file is read again when its size or time changes.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

export const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  // /jo.crt: the type iOS Safari offers to install as a profile.
  '.pem': 'application/x-x509-ca-cert',
};
// Text compresses to a fifth or less; fonts and pictures are compressed already.
const PACK = new Set(['.html', '.js', '.mjs', '.css', '.svg', '.webmanifest']);
const FOREVER = 'public, max-age=31536000, immutable';

export class Assets {
  // web: the page's folder; vendor: /vendor/<name> → the file in node_modules.
  constructor(web, vendor) {
    this.web = web;
    this.vendor = vendor;
    this.files = new Map(); // file → {size, mtimeMs, tag, body, gz, type}
  }

  // The file a URL path names, or null.
  resolve(p) {
    if (p === '/' || p === '/index.html') return path.join(this.web, 'index.html');
    if (p.startsWith('/vendor/')) return this.vendor[p.slice(8)] || null;
    const file = path.join(this.web, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
    return file.startsWith(this.web + path.sep) ? file : null;
  }

  // A file as sent, read and packed again only when it changed; null when there is none.
  get(file) {
    let st;
    try {
      st = fs.statSync(file);
    } catch {
      return null;
    }
    if (!st.isFile()) return null;
    const hit = this.files.get(file);
    if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs && !hit.stale?.()) return hit;
    const ext = path.extname(file);
    let body = fs.readFileSync(file);
    let deps = [];
    // A stylesheet names its fonts, and the page its modules and stylesheets, by version: they change with them.
    if (ext === '.css') ({ body, deps } = this.versioned(body.toString('utf8'), /url\((['"]?)(\/[^'")?#]+)\1\)/g, (m, q, u, v) => `url(${q}${u}?v=${v}${q})`));
    else if (file === path.join(this.web, 'index.html')) ({ body, deps } = this.page(body.toString('utf8')));
    const a = { size: st.size, mtimeMs: st.mtimeMs, type: TYPES[ext] || 'application/octet-stream', body, tag: hash(body) };
    if (deps.length) a.stale = () => deps.some(([f, tag]) => this.get(f)?.tag !== tag);
    if (PACK.has(ext) && body.length > 1024) a.gz = zlib.gzipSync(body, { level: 9 });
    this.files.set(file, a);
    return a;
  }

  // `text` with the local addresses `re` finds given their files' versions; `put(match, ...groups, version)` writes one.
  versioned(text, re, put) {
    const deps = [];
    const body = text.replace(re, (m, ...g) => {
      const u = g.find((x) => typeof x === 'string' && x.startsWith('/'));
      const f = this.resolve(u);
      const a = f && this.get(f);
      if (!a) return m;
      deps.push([f, a.tag]);
      return put(m, ...g.slice(0, -2), a.tag);
    });
    return { body: Buffer.from(body), deps };
  }

  // index.html, with its stylesheets, icons and first script by version, an import map giving every module its
  // version (the imports inside them, and the one loaded later), and those the first one imports fetched together
  // with it rather than one after another.
  page(html) {
    const mods = [
      ...fs.readdirSync(this.web).filter((n) => n.endsWith('.js')).map((n) => '/' + n),
      ...Object.keys(this.vendor).filter((n) => n.endsWith('.mjs')).map((n) => '/vendor/' + n),
    ];
    const map = {};
    const deps = [];
    for (const m of mods) {
      const f = this.resolve(m);
      const a = this.get(f);
      if (!a) continue;
      map[m] = `${m}?v=${a.tag}`;
      deps.push([f, a.tag]);
    }
    const r = this.versioned(html, /(href|src)="(\/[^"?#]+)"/g, (m, attr, u, v) => `${attr}="${u}?v=${v}"`);
    const entry = /<script type="module" src="(\/[^"?]+)/.exec(html)?.[1];
    const pre = Object.entries(map)
      .filter(([m]) => m !== entry)
      .map(([, u]) => `<link rel="modulepreload" href="${u}">`)
      .join('\n');
    // The map comes before anything loads a module.
    const head = `<script type="importmap">${JSON.stringify({ imports: map })}</script>\n${pre}\n`;
    const body = r.body.toString('utf8').replace(/<link /, (m) => head + m);
    return { body: Buffer.from(body), deps: [...deps, ...r.deps] };
  }

  // Answers a GET for `file`: 304 when the browser has it, packed when it takes gzip, kept for good when asked for by
  // its current version. False when there is no such file.
  send(req, res, file, version) {
    const a = file && this.get(file);
    if (!a) return false;
    const gz = a.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    const etag = `"${a.tag}${gz ? '-gz' : ''}"`;
    const head = {
      'content-type': a.type,
      'cache-control': version && version === a.tag ? FOREVER : 'no-cache',
      etag,
      ...(a.gz ? { vary: 'accept-encoding' } : {}),
    };
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, head);
      return res.end(), true;
    }
    const body = gz ? a.gz : a.body;
    res.writeHead(200, { ...head, ...(gz ? { 'content-encoding': 'gzip' } : {}), 'content-length': body.length });
    res.end(body);
    return true;
  }
}

const hash = (b) => crypto.createHash('sha256').update(b).digest('base64url').slice(0, 12);
