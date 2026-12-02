// Off the LAN, the way Persona does it: a relay on a machine the phone can reach (the dev box), and this Mac
// dialing out to it, so nothing here listens for the outside. A phone's connection to the relay is carried byte for
// byte to jod's local port, where the token and Origin checks run as for any other client. TLS ends at the relay,
// with a certificate from Jo's root, so a phone that trusts Jo already trusts it.
//
// The relay is this file alone, with no packages: `node relay.js <dir>`, <dir> holding cert.pem, key.pem and
// relay.json ({ port, key }). Phones use `port`, the Mac links on `port + 1`. The Mac keeps one control connection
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

function join(a, b) {
  a.pipe(b);
  b.pipe(a);
  a.on('close', () => b.destroy());
  b.on('close', () => a.destroy());
  a.resume();
  b.resume();
}

export function serve(dir, log = console.log) {
  const conf = JSON.parse(fs.readFileSync(path.join(dir, 'relay.json'), 'utf8'));
  const creds = { key: fs.readFileSync(path.join(dir, 'key.pem')), cert: fs.readFileSync(path.join(dir, 'cert.pem')) };
  let control = null;
  const waiting = new Map(); // id → a phone's connection, held until the Mac's pipe for it comes
  const phones = tls.createServer(creds, (sock) => {
    sock.on('error', () => {});
    if (!control) return sock.destroy();
    const id = crypto.randomBytes(9).toString('base64url');
    sock.pause();
    waiting.set(id, sock);
    setTimeout(() => waiting.delete(id) && sock.destroy(), 10_000);
    control.write(`OPEN ${id}\n`);
  });
  const links = tls.createServer(creds, (sock) => {
    sock.on('error', () => {});
    sock.setKeepAlive(true, 15_000);
    firstLine(sock, (line) => {
      const [verb, key, id] = line.split(' ');
      if (!same(key, conf.key)) return sock.destroy();
      if (verb === 'PIPE') {
        const phone = waiting.get(id);
        waiting.delete(id);
        return phone ? join(phone, sock) : sock.destroy();
      }
      if (verb !== 'LINK') return sock.destroy();
      control?.destroy();
      control = sock;
      log('relay: Mac linked from', sock.remoteAddress);
      sock.on('close', () => control === sock && ((control = null), log('relay: Mac gone')));
      sock.setEncoding('utf8');
      sock.on('data', (d) => d.includes('PING') && sock.write('PONG\n'));
      sock.resume();
    });
  });
  phones.listen(conf.port, () => log(`relay: phones on ${conf.port}, the Mac on ${conf.port + 1}`));
  links.listen(conf.port + 1);
  return () => (phones.close(), links.close(), control?.destroy());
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
