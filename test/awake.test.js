import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Awake } from '../server/awake.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const list = (...states) => states.map((state, i) => ({ id: `t${i}`, state }));

function fakeSpawn() {
  const procs = [];
  const spawn = (cmd, args) => {
    const p = new EventEmitter();
    Object.assign(p, { cmd, args, killed: false });
    p.kill = () => {
      p.killed = true;
      setImmediate(() => p.emit('exit', null, 'SIGTERM'));
    };
    procs.push(p);
    return p;
  };
  return { spawn, procs };
}

test('caffeinate runs while any session works and ends a while after the last one stops', async () => {
  const sessions = new EventEmitter();
  const { spawn, procs } = fakeSpawn();
  const awake = new Awake({ sessions, config: { awake: true }, spawn, linger: 100 });
  sessions.emit('change', list('idle', 'done', null));
  assert.equal(procs.length, 0);
  sessions.emit('change', list('working', 'done'));
  sessions.emit('change', list('working', 'working'));
  assert.equal(procs.length, 1);
  assert.deepEqual([procs[0].cmd, procs[0].args], ['caffeinate', ['-i', '-w', String(process.pid)]]);
  assert.equal(awake.active, true);
  // Back to work within the linger: the same caffeinate keeps going.
  sessions.emit('change', list('done', 'idle'));
  await wait(40);
  sessions.emit('change', list('working', 'idle'));
  await wait(150);
  assert.deepEqual([procs.length, procs[0].killed, awake.active], [1, false, true]);
  sessions.emit('change', list('done', 'idle'));
  await wait(40);
  assert.equal(procs[0].killed, false);
  await wait(110);
  assert.deepEqual([procs[0].killed, awake.active], [true, false]);
  sessions.emit('change', list('working'));
  assert.equal(procs.length, 2);
});

test('awake: false never starts it', () => {
  const sessions = new EventEmitter();
  const { spawn, procs } = fakeSpawn();
  const awake = new Awake({ sessions, config: { awake: false }, spawn });
  sessions.emit('change', list('working'));
  assert.deepEqual([procs.length, awake.active], [0, false]);
});

test('a caffeinate that ended on its own is started again', () => {
  const sessions = new EventEmitter();
  const { spawn, procs } = fakeSpawn();
  const awake = new Awake({ sessions, config: { awake: true }, spawn });
  sessions.emit('change', list('working'));
  procs[0].emit('exit', 0, null);
  assert.equal(awake.active, false);
  sessions.emit('change', list('working', 'working'));
  assert.deepEqual([procs.length, awake.active], [2, true]);
});
