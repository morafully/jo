// Keeps the Mac from idle sleep while an agent works: `caffeinate -i -w <jod pid>` runs while any
// session is working and ends 30 s after the last one stops, so a run of short turns does not flap it.
// `-w` ties it to jod: it goes away with this process, however that ends.
import { spawn as spawnProcess } from 'node:child_process';

export class Awake {
  constructor({ sessions, config, log = () => {}, spawn = spawnProcess, linger = 30000 }) {
    this.config = config;
    this.log = log;
    this.spawn = spawn;
    this.linger = linger;
    this.proc = null;
    this.timer = null;
    sessions.on('change', (list) => this.update(list.some((s) => s.state === 'working')));
  }

  get active() {
    return Boolean(this.proc);
  }

  update(working) {
    if (!this.config.awake) return;
    if (working) {
      clearTimeout(this.timer);
      this.timer = null;
      if (!this.proc) this.start();
    } else if (this.proc && !this.timer) this.timer = setTimeout(() => this.stop(), this.linger);
  }

  start() {
    const p = this.spawn('caffeinate', ['-i', '-w', String(process.pid)], { stdio: 'ignore' });
    this.proc = p;
    const gone = () => {
      if (this.proc === p) this.proc = null;
    };
    p.on('error', (e) => {
      gone();
      this.log(`awake: ${e.message}`);
    });
    p.on('exit', gone);
    this.log('awake: on');
  }

  stop() {
    this.timer = null;
    this.proc?.kill();
    this.proc = null;
    this.log('awake: off');
  }
}
