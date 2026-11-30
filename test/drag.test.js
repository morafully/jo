import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Otty's drag image is the item shrunk to at most 280pt; its divider spans the list, so a divider shrinks by the
// list's width. The item left in place is marked, the image of it is not.
test('a picked-up item shrinks as Otty shrinks it, and only the one left in place is marked dragged', () => {
  const app = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  const src = app.match(/function lift\(node, id, group, peer, x0, y0\) \{[\s\S]*?\n\}/)[0];
  const node = (cls, left, width) => {
    const classes = new Set(cls.split(' '));
    const rect = { left, top: 100, width, height: 15 };
    return { classes, style: {}, classList: { add: (c) => classes.add(c), contains: (c) => classes.has(c) }, getBoundingClientRect: () => rect, cloneNode: () => node([...classes].join(' '), left, width) };
  };
  const side = node('', 0, 437);
  const document = { body: { append() {}, classList: { add() {} } } };
  const lift = new Function('hoverCard', 'el', '$', 'document', `${src}\nreturn lift;`)(() => {}, () => ({ style: {} }), () => side, document);

  const divider = node('divider', 15.5, 406);
  const d = lift(divider, 'd', 'g', '', 200, 107);
  assert.equal(d.k, 280 / 437);
  assert.ok(divider.classes.has('dragged'));
  assert.ok(d.ghost.classes.has('drag-ghost') && !d.ghost.classes.has('dragged'));
  assert.equal(lift(node('row', 7.5, 422), 'r', 'g', '', 200, 107).k, 280 / 422);
  assert.equal(lift(node('row', 7.5, 200), 'r', 'g', '', 100, 107).k, 1);
});
