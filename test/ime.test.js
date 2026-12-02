import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const app = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
const xterm = fs.readFileSync(new URL('../node_modules/@xterm/xterm/lib/xterm.mjs', import.meta.url), 'utf8');

// WebKit's Chinese IME commits a shifted A or ( before that key's keydown, while xterm still counts a key as down:
// Shift, the key before when typing fast, or one whose keyup went elsewhere (⌘Tab). xterm drops that text, and the
// first press typed nothing. imeShifted sends what xterm drops, but not what xterm reads from its textarea in the
// same turn, after a keydown the IME took (229) or a composition's end.
test('text an IME commits while xterm counts a key as down is sent once', async () => {
  // The rule imeShifted reads xterm's flags for.
  assert.match(xterm, /e\.inputType==="insertText"&&\(!e\.composed\|\|!this\._keyDownSeen\)/);
  assert.match(xterm, /if\(this\._keyPressHandled\)return!1/);

  const src = app.match(/function imeShifted\(term\) \{[\s\S]*?\n\}/)[0];
  const imeShifted = new Function(`${src}\nreturn imeShifted;`)();
  const sent = [];
  const term = { textarea: new EventTarget(), _core: { _keyDownSeen: true, _keyPressHandled: false }, input: (d) => sent.push(d) };
  imeShifted(term);
  const ta = term.textarea;
  const commit = (data) => ta.dispatchEvent(Object.assign(new Event('input', { composed: true }), { data, inputType: 'insertText' }));
  const turn = () => new Promise((r) => setTimeout(r));

  // A key xterm counts as down, the IME's text first: xterm drops it.
  commit('A');
  // A keydown the IME took: xterm reads its textarea for this turn's text.
  ta.dispatchEvent(Object.assign(new Event('keydown'), { keyCode: 229 }));
  commit('？');
  await turn();
  commit('（');
  ta.dispatchEvent(new Event('compositionend'));
  commit('，');
  await turn();
  // xterm sends it itself, or keypress already did.
  term._core._keyDownSeen = false;
  commit('…');
  Object.assign(term._core, { _keyDownSeen: true, _keyPressHandled: true });
  commit('B');
  assert.deepEqual(sent, ['A', '（']);
});
