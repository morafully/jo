import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Edits } from '../server/edits.js';

test('an edit waits for its text, and the list follows', async () => {
  const edits = new Edits();
  const seen = [];
  edits.on('change', (list) => seen.push(list));
  const e = edits.start('t1', 'draft');
  assert.deepEqual(edits.list(), [{ id: 't1', text: 'draft' }]);
  assert.equal(edits.end('t1', 'edited'), true);
  assert.equal(await e.done, 'edited');
  assert.deepEqual(edits.list(), []);
  assert.deepEqual(seen, [[{ id: 't1', text: 'draft' }], []]);
});

test('no text is no change, and an edit ends once', async () => {
  const edits = new Edits();
  const e = edits.start('t1', 'draft');
  assert.equal(edits.end('t1', null), true);
  assert.equal(await e.done, null);
  assert.equal(edits.end('t1', 'late'), false);
});

test('a newer edit in the terminal ends the older one unchanged, and the older request cannot end it', async () => {
  const edits = new Edits();
  const old = edits.start('t1', 'one');
  const now = edits.start('t1', 'two');
  assert.equal(await old.done, null);
  assert.equal(edits.end('t1', null, old), false);
  assert.deepEqual(edits.list(), [{ id: 't1', text: 'two' }]);
  edits.end('t1', 'two!', now);
  assert.equal(await now.done, 'two!');
});
