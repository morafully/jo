// Lines typed ahead for an agent, sent one at a time after its turn ends. Claude Code folds input that
// arrives mid-turn into the running turn at its next tool call, so nothing is typed while it works.
// The queue is the terminal's `jo.queue` label (a JSON array of strings): it survives restarts.
export const QUEUE = 'jo.queue';

const READY = new Set(['idle', 'done']);

export class Queue {
  constructor({ hc, sessions, log = () => {} }) {
    this.hc = hc;
    this.sessions = sessions;
    this.log = log;
    this.states = new Map(); // id → state last seen; forgotten when the core goes away
    this.written = new Map(); // id → {queue, at}: our last write, until the session list shows it
    this.chains = new Map(); // id → the change in progress, so changes to one queue run in order
    this.sending = new Set();
    this.held = new Map(); // id → ms a line went out, until the agent is seen working on it
    sessions.on('change', (list) => this.onChange(list));
    sessions.on('core', (up) => up || this.states.clear());
  }

  onChange(list) {
    for (const s of list) {
      const prev = this.states.get(s.id);
      this.states.set(s.id, s.state);
      if (s.state === 'working') this.held.delete(s.id);
      if (s.state === prev) continue;
      // A turn ended, or the agent is back and waiting. After a restart a `done` may be stale; idle is not.
      if ((prev === 'working' && READY.has(s.state)) || s.state === 'idle') this.kick(s.id);
    }
  }

  // What is queued: the session list, unless a write of ours has not reached it yet.
  current(id) {
    const shown = this.sessions.get(id)?.queue || [];
    const w = this.written.get(id);
    if (w && Date.now() - w.at < 5000 && JSON.stringify(w.queue) !== JSON.stringify(shown)) return w.queue;
    this.written.delete(id);
    return shown;
  }

  update(id, fn) {
    const run = (this.chains.get(id) || Promise.resolve()).then(async () => {
      const next = fn(this.current(id));
      await this.sessions.labelNow(id, { [QUEUE]: next.length ? JSON.stringify(next) : '' });
      this.written.set(id, { queue: next, at: Date.now() });
      return next;
    });
    this.chains.set(id, run.catch(() => {}));
    return run;
  }

  // POST /api/queue: {text} adds a line, {remove: i} drops one, {edit: i, text} rewrites one.
  async change(id, { text, remove, edit }) {
    if (!this.sessions.get(id)) return { error: 'not found' };
    const bad = (i, q) => !Number.isInteger(i) || i < 0 || i >= q.length;
    const noText = typeof text !== 'string' || !text.trim();
    try {
      const queue = await this.update(id, (q) => {
        if (edit !== undefined) {
          if (bad(edit, q)) throw new RangeError('no such line');
          if (noText) throw new RangeError('text required');
          return q.with(edit, text);
        }
        if (remove !== undefined) {
          if (bad(remove, q)) throw new RangeError('no such line');
          return q.toSpliced(remove, 1);
        }
        if (noText) throw new RangeError('text required');
        return [...q, text];
      });
      if (edit === undefined && remove === undefined) this.kick(id);
      return { queue };
    } catch (e) {
      if (e instanceof RangeError) return { error: e.message };
      throw e;
    }
  }

  // Types the first line if the agent waits for input and nothing of ours is still on its way.
  async kick(id) {
    const s = this.sessions.get(id);
    const queue = this.current(id);
    if (!s || !s.agent || !READY.has(s.state) || !queue.length || this.sending.has(id)) return;
    if (Date.now() - (this.held.get(id) || 0) < 15000) return;
    const text = queue[0];
    this.sending.add(id);
    this.held.set(id, Date.now());
    try {
      // terminal.send waits for quiet, and for a draft the person is typing, before it types.
      await this.hc.call('terminal.send', { terminal: id, text }, { timeout: 70000 });
    } catch (e) {
      this.held.delete(id);
      this.sending.delete(id);
      return this.log(`queue ${id}: ${e.message}`);
    }
    this.log(`queue ${id}: sent`);
    await this.update(id, (q) => (q.includes(text) ? q.toSpliced(q.indexOf(text), 1) : q)).catch((e) => this.log(`queue ${id}: ${e.message}`));
    this.sending.delete(id);
  }
}
