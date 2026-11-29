import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The WebGL renderer caches a glyph the first time it draws it; one drawn before its face loads keeps the
// fallback font (PingFang's proportional, slanted Latin), so start() loads every face the terminal can use.
test('every JetBrains Mono face in style.css is loaded before the terminal draws', () => {
  const css = fs.readFileSync(new URL('../web/style.css', import.meta.url), 'utf8');
  const app = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  const loaded = app.match(/const faces = \[(.*?)\];/)[1];
  const faces = [...css.matchAll(/@font-face \{ font-family: 'JetBrains Mono';[^}]*font-weight: (\d+); font-style: (\w+);/g)];
  assert.ok(faces.length >= 4);
  for (const [, weight, style] of faces) {
    const face = `${style === 'italic' ? 'italic ' : ''}${weight} 13px "JetBrains Mono"`;
    assert.ok(loaded.includes(`'${face}'`), `${face} is not loaded in start()`);
  }
});
