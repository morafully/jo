import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const app = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');

// The phone took the size while the Mac window kept its focus: no focus event comes back, the pointer moving does.
test('the pointer moving in the desktop window takes the terminal size back, once a second', () => {
  const src = app.match(/function claimSize\(e\) \{[\s\S]*?\n\}/)[0];
  const sent = [];
  const deps = { view: { id: 's' }, phone: () => false, active: () => true, tellSize: (v) => sent.push(v), claimedAt: 0, Date: { now: () => clock } };
  let clock = 10_000;
  const claimSize = new Function(...Object.keys(deps), `${src}\nreturn claimSize;`)(...Object.values(deps));

  claimSize({ buttons: 0 });
  assert.equal(sent.length, 1);
  clock += 500;
  claimSize({ buttons: 0 });
  assert.equal(sent.length, 1, 'at most once a second');
  clock += 600;
  claimSize({ buttons: 1 });
  assert.equal(sent.length, 1, 'not while dragging');
  claimSize({ buttons: 0 });
  assert.equal(sent.length, 2);
  assert.equal(sent[1], deps.view);
});

test('the pointer claims nothing on a phone, in a window not in front, or with no terminal shown', () => {
  const src = app.match(/function claimSize\(e\) \{[\s\S]*?\n\}/)[0];
  for (const own of [{ phone: () => true }, { active: () => false }, { view: null }]) {
    const sent = [];
    const deps = { view: { id: 's' }, phone: () => false, active: () => true, tellSize: (v) => sent.push(v), claimedAt: 0, ...own };
    new Function(...Object.keys(deps), `${src}\nreturn claimSize;`)(...Object.values(deps))({ buttons: 0 });
    assert.equal(sent.length, 0, Object.keys(own)[0]);
  }
});
