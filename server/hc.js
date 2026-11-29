// herdr-core (hc) client: plain JSON-RPC calls, the event subscription and framed attach streams.
// Protocol: schema/README.md in herdr-core. Plain mode is one JSON message per line; `hello {framed:true}`
// switches a connection to frames of [channel u32 LE][kind u8][len u32 LE][payload].
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';

export const FRAME = { DATA: 0, CREDIT: 1, CLOSE: 2, RESIZE: 3, FOCUS: 4, FACTS: 5 };

// Same lookup order as hc itself: $HC_SOCKET, `socket` in config.toml, the runtime dir, then the state dir.
export function socketPath(env = process.env) {
  if (env.HC_SOCKET) return env.HC_SOCKET;
  const home = env.HOME || os.homedir();
  const configHome = env.XDG_CONFIG_HOME || path.join(home, '.config');
  try {
    const toml = fs.readFileSync(path.join(configHome, 'herdr-core', 'config.toml'), 'utf8');
    const m = toml.match(/^\s*socket\s*=\s*"([^"]+)"/m);
    if (m) return m[1];
  } catch {}
  const session = env.HC_SESSION || 'default';
  if (env.XDG_RUNTIME_DIR) return path.join(env.XDG_RUNTIME_DIR, 'herdr-core', `${session}.sock`);
  const stateHome = env.XDG_STATE_HOME || path.join(home, '.local', 'state');
  return path.join(stateHome, 'herdr-core', session, `${session}.sock`);
}

export class HcError extends Error {
  constructor(message, kind, hint) {
    super(message);
    this.kind = kind;
    this.hint = hint;
  }
}

function lines(sock, onLine) {
  let buf = '';
  sock.setEncoding('utf8');
  sock.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (line.trim()) onLine(line);
    }
  });
}

export function encodeFrame(channel, kind, payload = Buffer.alloc(0)) {
  const head = Buffer.alloc(9);
  head.writeUInt32LE(channel, 0);
  head.writeUInt8(kind, 4);
  head.writeUInt32LE(payload.length, 5);
  return Buffer.concat([head, payload]);
}

// Incremental decoder: feed bytes, get back complete frames.
export class FrameDecoder {
  constructor() {
    this.buf = Buffer.alloc(0);
  }
  push(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    const out = [];
    while (this.buf.length >= 9) {
      const len = this.buf.readUInt32LE(5);
      if (this.buf.length < 9 + len) break;
      out.push({
        channel: this.buf.readUInt32LE(0),
        kind: this.buf.readUInt8(4),
        payload: this.buf.subarray(9, 9 + len),
      });
      this.buf = this.buf.subarray(9 + len);
    }
    return out;
  }
}

export class Hc {
  constructor({ socket = socketPath(), timeout = 5000 } = {}) {
    this.socket = socket;
    this.timeout = timeout;
  }

  // One call per connection, as the protocol allows; the socket is local and cheap to open.
  call(method, params = {}, { timeout = this.timeout } = {}) {
    return new Promise((resolve, reject) => {
      const sock = net.createConnection(this.socket);
      const timer = setTimeout(() => {
        sock.destroy();
        reject(new HcError(`${method}: timed out`, 'timeout'));
      }, timeout);
      sock.on('error', (err) => {
        clearTimeout(timer);
        const kind = err.code === 'ENOENT' || err.code === 'ECONNREFUSED' ? 'not_running' : 'io';
        reject(new HcError(`${method}: ${err.message}`, kind));
      });
      lines(sock, (line) => {
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          return;
        }
        if (msg.id !== 1) return;
        clearTimeout(timer);
        sock.end();
        if (msg.error) {
          const data = msg.error.data || {};
          reject(new HcError(msg.error.message, data.kind || 'rpc', data.hint));
        } else resolve(msg.result);
      });
      sock.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) + '\n');
    });
  }

  // Follows every terminal: emits 'snapshot' (array of terminals) and 'event' ({type, terminal, data, seq}).
  // Reconnects with backoff; a fresh snapshot follows every reconnect and every `missed`.
  subscribe(params = {}) {
    const em = new EventEmitter();
    let sock = null;
    let stopped = false;
    let delay = 500;
    let watchdog = null;
    const arm = () => {
      clearTimeout(watchdog);
      // Heartbeats arrive every 15 s; silence for 45 s means the line is gone.
      watchdog = setTimeout(() => sock && sock.destroy(), 45000);
    };
    const connect = () => {
      if (stopped) return;
      sock = net.createConnection(this.socket);
      let seq = 0;
      sock.on('connect', () => {
        sock.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'events.subscribe', params }) + '\n');
        arm();
      });
      lines(sock, (line) => {
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          return;
        }
        arm();
        if (msg.id === 1) {
          if (msg.error) {
            em.emit('error', new HcError(msg.error.message, msg.error.data?.kind || 'rpc'));
            sock.destroy();
            return;
          }
          delay = 500;
          seq = msg.result.seq;
          em.emit('connected');
          em.emit('snapshot', msg.result.terminals);
        } else if (msg.method === 'missed') {
          seq = msg.params.seq;
          em.emit('snapshot', msg.params.terminals);
        } else if (msg.method === 'event') {
          if (msg.params.seq <= seq) return;
          seq = msg.params.seq;
          em.emit('event', msg.params);
        }
      });
      sock.on('error', () => {});
      sock.on('close', () => {
        clearTimeout(watchdog);
        if (stopped) return;
        em.emit('disconnected');
        setTimeout(connect, delay);
        delay = Math.min(delay * 2, 10000);
      });
    };
    connect();
    em.stop = () => {
      stopped = true;
      clearTimeout(watchdog);
      sock && sock.destroy();
    };
    return em;
  }

  // A framed connection carrying one attach stream. Emits 'data' (Buffer), 'resize' ({cols, rows}),
  // 'close' (reason object or null). Call write/resize/focus/credit/close on it.
  async attach({ terminal, cols, rows, observe = false, history = 0, display }) {
    const sock = net.createConnection(this.socket);
    const em = new EventEmitter();
    const dec = new FrameDecoder();
    let channel = null;
    let attachId = null;
    let phase = 'hello';
    let pending = '';
    let closed = false;
    const pendingCalls = new Map();
    let nextId = 2;
    // The first paint can arrive in the same read as the attach reply, before the caller has listeners:
    // hold stream events until start().
    let started = false;
    const backlog = [];
    const emit = (name, arg) => (started ? em.emit(name, arg) : backlog.push([name, arg]));

    const finish = (reason) => {
      if (closed) return;
      closed = true;
      sock.destroy();
      for (const { reject } of pendingCalls.values()) reject(new HcError('stream closed', 'closed'));
      emit('close', reason);
    };
    const send = (kind, payload, ch = channel) => {
      if (!closed && sock.writable) sock.write(encodeFrame(ch, kind, payload));
    };
    const rpc = (method, params) =>
      new Promise((resolve, reject) => {
        const id = nextId++;
        pendingCalls.set(id, { resolve, reject });
        send(FRAME.DATA, Buffer.from(JSON.stringify({ jsonrpc: '2.0', id, method, params })), 0);
      });

    const onFrames = (frames) => {
      for (const f of frames) {
        if (f.channel === 0) {
          if (f.kind !== FRAME.DATA) continue;
          let msg;
          try {
            msg = JSON.parse(f.payload.toString('utf8'));
          } catch {
            continue;
          }
          const call = pendingCalls.get(msg.id);
          if (call) {
            pendingCalls.delete(msg.id);
            // Stream frames may follow in this same read; the channel must be known before they are handled.
            if (msg.id === attachId && msg.result) channel = msg.result.channel;
            if (msg.error) call.reject(new HcError(msg.error.message, msg.error.data?.kind || 'rpc', msg.error.data?.hint));
            else call.resolve(msg.result);
          }
        } else if (f.channel === channel) {
          if (f.kind === FRAME.DATA) emit('data', Buffer.from(f.payload));
          else if (f.kind === FRAME.RESIZE && f.payload.length >= 4)
            emit('resize', { cols: f.payload.readUInt16LE(0), rows: f.payload.readUInt16LE(2) });
          else if (f.kind === FRAME.CLOSE) {
            let reason = null;
            try {
              reason = f.payload.length ? JSON.parse(f.payload.toString('utf8')) : null;
            } catch {}
            finish(reason);
          }
        }
      }
    };

    const ready = new Promise((resolve, reject) => {
      sock.on('error', (err) => {
        reject(new HcError(err.message, err.code === 'ENOENT' || err.code === 'ECONNREFUSED' ? 'not_running' : 'io'));
        finish({ reason: 'io' });
      });
      sock.on('close', () => finish({ reason: 'disconnected' }));
      sock.on('connect', () => {
        sock.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'hello', params: { framed: true, generation: 1 } }) + '\n');
      });
      sock.on('data', (chunk) => {
        if (phase === 'hello') {
          // The hello reply is the last plain line; everything after it is frames.
          pending += chunk.toString('latin1');
          const nl = pending.indexOf('\n');
          if (nl < 0) return;
          const line = Buffer.from(pending.slice(0, nl), 'latin1').toString('utf8');
          const rest = Buffer.from(pending.slice(nl + 1), 'latin1');
          phase = 'framed';
          let msg;
          try {
            msg = JSON.parse(line);
          } catch {
            reject(new HcError('bad hello reply', 'protocol'));
            return finish({ reason: 'protocol' });
          }
          if (msg.error) {
            reject(new HcError(msg.error.message, msg.error.data?.kind || 'rpc'));
            return finish({ reason: 'hello' });
          }
          attachId = nextId;
          rpc('terminal.attach', { terminal, cols, rows, observe, history, display })
            .then(resolve)
            .catch((err) => {
              reject(err);
              finish({ reason: err.kind || 'attach' });
            });
          if (rest.length) onFrames(dec.push(rest));
        } else onFrames(dec.push(chunk));
      });
    });

    const res = await ready;
    em.info = res;
    em.start = () => {
      started = true;
      for (const [name, arg] of backlog.splice(0)) em.emit(name, arg);
    };
    em.write = (buf) => send(FRAME.DATA, Buffer.isBuffer(buf) ? buf : Buffer.from(buf));
    em.credit = (n) => {
      const b = Buffer.alloc(4);
      b.writeUInt32LE(n);
      send(FRAME.CREDIT, b);
    };
    em.resize = (c, r) => {
      const b = Buffer.alloc(4);
      b.writeUInt16LE(c, 0);
      b.writeUInt16LE(r, 2);
      send(FRAME.RESIZE, b);
    };
    em.focus = (on) => send(FRAME.FOCUS, Buffer.from([on ? 1 : 0]));
    em.close = () => {
      send(FRAME.CLOSE);
      setTimeout(() => finish(null), 200);
    };
    return em;
  }
}
