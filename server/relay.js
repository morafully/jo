// Off the LAN, the way Persona does it: a relay on a machine the phone can reach (the dev box), and this Mac
// dialing out to it, so nothing here listens for the outside. A phone's connection to the relay is carried byte for
// byte to jod's local port, where the token and Origin checks run as for any other client. TLS ends at the relay,
// with a certificate from Jo's root, so a phone that trusts Jo already trusts it.
//
// The relay is this file alone, with no packages: `node relay.js <dir>`, <dir> holding cert.pem, key.pem and
// relay.json ({ port, key, local? }). Phones use `port`, the Mac links on `port + 1`. The Mac keeps one control connection
// ("LINK <key>"); for each phone the relay writes "OPEN <id>" on it, and the Mac answers with a connection of its
// own ("PIPE <key> <id>") that it joins to jod.
import fs from 'node:fs';
import net from 'node:net';
import tls from 'node:tls';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const same = (a, b) => {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

// The first line a link connection sends; what comes after it stays in the stream.
function firstLine(sock, fn) {
  let buf = Buffer.alloc(0);
  const read = (d) => {
    buf = Buffer.concat([buf, d]);
    const i = buf.indexOf(10);
    if (i < 0) return buf.length > 512 && sock.destroy();
    sock.off('data', read);
    sock.pause();
    if (i + 1 < buf.length) sock.unshift(buf.subarray(i + 1));
    fn(buf.subarray(0, i).toString());
  };
  sock.on('data', read);
}

// What a phone gets while no Mac is linked (asleep, lid closed, off the network): an answer from the relay itself,
// 503, so the page can say the Mac is away rather than that the network is. The app's page reads it across origins.
const APP = 'jo://app';
function away(sock) {
  let head = '';
  const answer = () => {
    const origin = /^origin:[ \t]*(\S+)/im.exec(head)?.[1];
    const cors = origin === APP ? `access-control-allow-origin: ${APP}\r\naccess-control-allow-headers: authorization, content-type\r\naccess-control-allow-methods: GET, POST\r\n` : '';
    const body = head.startsWith('OPTIONS') ? '' : JSON.stringify({ error: 'Mac 已合盖或睡眠', kind: 'mac_offline' });
    const status = body ? '503 Service Unavailable' : '204 No Content';
    sock.end(`HTTP/1.1 ${status}\r\n${cors}content-type: application/json\r\ncache-control: no-store\r\ncontent-length: ${Buffer.byteLength(body)}\r\nconnection: close\r\n\r\n${body}`);
  };
  sock.setEncoding('latin1');
  sock.on('data', (d) => {
    head += d;
    if (!head.includes('\r\n\r\n') && head.length <= 16384) return;
    sock.removeAllListeners('data');
    answer();
  });
  sock.resume();
  setTimeout(() => sock.destroy(), 5000).unref();
}

function join(a, b) {
  a.pipe(b);
  b.pipe(a);
  a.on('close', () => b.destroy());
  b.on('close', () => a.destroy());
  a.resume();
  b.resume();
}

// `silent`: how long the Mac may say nothing (it pings every 20 s) before it counts as gone. A Mac that sleeps does not
// close its connections; it stops answering.
export function serve(dir, log = console.log, { silent = 45_000 } = {}) {
  const conf = JSON.parse(fs.readFileSync(path.join(dir, 'relay.json'), 'utf8'));
  const creds = { key: fs.readFileSync(path.join(dir, 'key.pem')), cert: fs.readFileSync(path.join(dir, 'cert.pem')) };
  let control = null;
  const waiting = new Map(); // id → a phone's connection, held until the Mac's pipe for it comes
  const pipes = new Set(); // the Mac's ends of the phones' connections, cut with it so the phones learn at once
  const phones = tls.createServer(creds, (sock) => {
    sock.on('error', () => {});
    sock.pause();
    if (!control) return away(sock);
    const id = crypto.randomBytes(9).toString('base64url');
    waiting.set(id, sock);
    setTimeout(() => waiting.delete(id) && away(sock), 10_000);
    control.write(`OPEN ${id}\n`);
  });
  const quiet = setInterval(() => control && Date.now() - control.heard > silent && control.destroy(), Math.min(5000, silent / 3));
  const links = tls.createServer(creds, (sock) => {
    sock.on('error', () => {});
    sock.setKeepAlive(true, 15_000);
    firstLine(sock, (line) => {
      const [verb, key, id] = line.split(' ');
      if (!same(key, conf.key)) return sock.destroy();
      if (verb === 'PIPE') {
        const phone = waiting.get(id);
        waiting.delete(id);
        if (!phone) return sock.destroy();
        pipes.add(sock);
        sock.on('close', () => pipes.delete(sock));
        return join(phone, sock);
      }
      if (verb !== 'LINK') return sock.destroy();
      control?.destroy();
      control = sock;
      sock.heard = Date.now();
      log('relay: Mac linked from', sock.remoteAddress);
      sock.on('close', () => {
        if (control !== sock) return;
        control = null;
        for (const p of pipes) p.destroy();
        log('relay: Mac gone');
      });
      sock.setEncoding('utf8');
      sock.on('data', (d) => ((sock.heard = Date.now()), d.includes('PING') && sock.write('PONG\n')));
      sock.resume();
    });
  });
  // Jo on this machine too (jo box), with its own herdr-core: phones on `local.port` reach its jod here directly, under
  // the same certificate. It needs no Mac, so it stays up while the Mac sleeps.
  const box =
    conf.local &&
    tls.createServer(creds, (sock) => {
      sock.on('error', () => {});
      const jod = net.connect(conf.local.to, '127.0.0.1');
      jod.on('error', () => sock.destroy());
      join(sock, jod);
    });
  phones.listen(conf.port, () => log(`relay: phones on ${conf.port}, the Mac on ${conf.port + 1}` + (box ? `, this machine on ${conf.local.port}` : '')));
  links.listen(conf.port + 1);
  box?.listen(conf.local.port);
  return () => (clearInterval(quiet), phones.close(), links.close(), box?.close(), control?.destroy());
}

// This Mac's end: keeps the control connection up, and joins every phone the relay announces to jod's port. Company
// networks cut long connections now and then, so it pings, and dials again when the line goes.
export function link({ host, port, key, ca }, local, log = console.log) {
  const dial = (line, then) => {
    const s = tls.connect({ host, port: port + 1, ca }, () => (s.write(line + '\n'), then?.(s)));
    s.setKeepAlive(true, 15_000);
    return s;
  };
  let stop = false;
  let retry = null;
  let control = null;
  let delay = 1000;
  let said = '';
  const say = (m) => m !== said && log((said = m));
  const up = () => {
    let heard = Date.now();
    let buf = '';
    const c = (control = dial(`LINK ${key}`, () => ((delay = 1000), say(`relay: linked to ${host}:${port}`))));
    c.setEncoding('utf8');
    c.on('data', (d) => {
      heard = Date.now();
      buf += d;
      for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) {
        const [verb, id] = buf.slice(0, i).split(' ');
        if (verb !== 'OPEN') continue;
        const pipe = dial(`PIPE ${key} ${id}`, () => join(pipe, net.connect(local, '127.0.0.1').on('error', () => pipe.destroy())));
        pipe.on('error', () => {});
      }
    });
    const beat = setInterval(() => (Date.now() - heard > 60_000 ? c.destroy() : c.write('PING\n')), 20_000);
    c.on('error', (e) => say(`relay: ${host}:${port} ${e.code || e.message}`));
    c.on('close', () => {
      clearInterval(beat);
      if (!stop) retry = setTimeout(up, (delay = Math.min(delay * 2, 30_000)));
    });
  };
  up();
  return () => ((stop = true), clearTimeout(retry), control?.destroy());
}

// Run as a program: the dev box's home can be a symlink, and Node names this module by its real path.
if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) serve(path.resolve(process.argv[2] || '.'));
