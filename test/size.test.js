import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const app = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
const src = app.match(/function claimSize\(e\) \{[\s\S]*?\n\}/)[0];

// The other screen took the size while this one kept its focus: no focus event comes back, the pointer does.
test('the pointer moving, a click or a tap, or a scroll takes the terminal size back, once a second', () => {
  const sent = [];
  let clock = 10_000;
  const deps = { view: { id: 's' }, active: () => true, tellSize: (v) => sent.push(v), claimedAt: 0, Date: { now: () => clock } };
  const claimSize = new Function(...Object.keys(deps), `${src}\nreturn claimSize;`)(...Object.values(deps));

  claimSize({ type: 'pointermove', buttons: 0 });
  assert.equal(sent.length, 1);
  clock += 500;
  claimSize({ type: 'pointermove', buttons: 0 });
  assert.equal(sent.length, 1, 'at most once a second');
  clock += 600;
  claimSize({ type: 'pointermove', buttons: 1 });
  assert.equal(sent.length, 1, 'not while dragging');
  // A finger on a phone's screen is down as it starts.
  claimSize({ type: 'pointerdown', buttons: 1 });
  assert.equal(sent.length, 2, 'a tap');
  clock += 1100;
  claimSize({ type: 'wheel', buttons: 0 });
  assert.equal(sent.length, 3, 'a scroll with the pointer still');
  assert.equal(sent[2], deps.view);
});

test('the pointer claims nothing in a window or page not in front, or with no terminal shown', () => {
  for (const own of [{ active: () => false }, { view: null }]) {
    const sent = [];
    const deps = { view: { id: 's' }, active: () => true, tellSize: (v) => sent.push(v), claimedAt: 0, ...own };
    new Function(...Object.keys(deps), `${src}\nreturn claimSize;`)(...Object.values(deps))({ type: 'pointerdown', buttons: 1 });
    assert.equal(sent.length, 0, Object.keys(own)[0]);
  }
});
