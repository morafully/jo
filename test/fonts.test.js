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

// A row's title sets 【】 as Otty does, by margins (style.css): the one that starts the title loses more than those
// within it, and the one that ends it keeps the agent's mark where it was. CSS cannot tell them apart past text.
test("a row's title marks the 【 that starts it and the 】 that ends it, not those within", () => {
  const app = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  const src = app.match(/function setTitle\(node, text\) \{[\s\S]*?\n\}/)[0];
  const el = (tag, cls, text) => `${text}:${cls}`;
  const setTitle = new Function('ios', 'el', `${src}\nreturn setTitle;`)(false, el);
  const set = (cls, text) => {
    const node = { classList: { contains: (c) => c === cls }, replaceChildren: (...parts) => (node.parts = parts) };
    setTitle(node, text);
    return node.parts ?? node.textContent;
  };
  assert.deepEqual(set('title', '【进行中】报表【未沉淀】'), ['【:p-open p-lead', '进行中', '】:p-close', '报表', '【:p-open', '未沉淀', '】:p-close p-tail']);
  assert.deepEqual(set('title', 'jo【x】d'), ['jo', '【:p-open', 'x', '】:p-close', 'd']);
  // Off iOS the title bar keeps 'halt'.
  assert.equal(set('btitle', '【进行中】报表'), '【进行中】报表');
});
