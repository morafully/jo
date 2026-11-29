// $EDITOR in Jo's terminals (Ctrl+G in Claude): `jo edit <file>` hands the text to the window that
// shows the terminal and waits until it comes back. In memory only: a restart of the service ends the
// wait, and the program keeps the text it had.
import { EventEmitter } from 'node:events';

export class Edits extends EventEmitter {
  constructor() {
    super();
    this.open = new Map(); // id → {text, done, finish}
  }

  list() {
    return [...this.open].map(([id, e]) => ({ id, text: e.text }));
  }

  // A newer edit in the same terminal ends the older one unchanged. `done` resolves with the text to
  // write back, or null for no change.
  start(id, text) {
    this.end(id, null);
    const e = { text };
    e.done = new Promise((resolve) => (e.finish = resolve));
    this.open.set(id, e);
    this.emit('change', this.list());
    return e;
  }

  // `e`: only that edit, so a request closing late never ends the one after it.
  end(id, text, e = this.open.get(id)) {
    if (!e || this.open.get(id) !== e) return false;
    this.open.delete(id);
    e.finish(text);
    this.emit('change', this.list());
    return true;
  }
}
