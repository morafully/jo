import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// The WebGL renderer caches a glyph the first time it draws it; one drawn before its face loads keeps the
// fallback font (PingFang's proportional, slanted Latin), so every face the terminal can use is loaded before a
// terminal opens (the list does not wait for them), and index.html fetches each with the page.
test('every JetBrains Mono face in style.css is loaded before the terminal draws', () => {
  const css = fs.readFileSync(new URL('../web/style.css', import.meta.url), 'utf8');
  const app = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  const html = fs.readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
  const loaded = app.match(/const FACES = \[(.*?)\];/)[1];
  const faces = [...css.matchAll(/@font-face \{ font-family: 'JetBrains Mono'; src: url\('([^']+)'\)[^}]*font-weight: (\d+); font-style: (\w+);/g)];
  assert.ok(faces.length >= 4);
  for (const [, file, weight, style] of faces) {
    const face = `${style === 'italic' ? 'italic ' : ''}${weight} 13px "JetBrains Mono"`;
    assert.ok(loaded.includes(`'${face}'`), `${face} is not loaded before a terminal opens`);
    assert.ok(html.includes(`<link rel="preload" as="font" type="font/woff2" crossorigin href="${file}">`), `${file} is not fetched with the page`);
  }
  assert.match(app, /function openView\(id\) \{\n  if \(!facesIn\) return void faces\.then\(/);
});

// From the second atlas merge on, addon-webgl 0.19 keeps an old page on the GPU and draws scraps of other glyphs;
// app.js makes every merge send all pages again. That reaches into the addon: its build must still keep a page's
// texture as {version} under _renderer._glyphRenderer.value and send the page only when that version differs.
test('a glyph atlas merge sends every page to the GPU again and redraws the screen', () => {
  const app = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  const addon = fs.readFileSync(new URL('../node_modules/@xterm/addon-webgl/lib/addon-webgl.mjs', import.meta.url), 'utf8');
  assert.match(addon, /this\._renderer=this\._register\(new /);
  assert.match(addon, /this\._glyphRenderer\.value\?\.setAtlas\(/);
  assert.match(addon, /this\._atlas\.pages\[(\w)\]\.version!==this\._atlasTextures\[\1\]\.version&&this\._bindAtlasPageTexture\(/);
  assert.match(app, /gl\.onRemoveTextureAtlasCanvas\(\(\) => atlasMerged\(term, gl\)\)/);
  const src = app.match(/function atlasMerged\(term, gl\) \{[\s\S]*?\n\}/)[0];
  const atlasMerged = new Function(`${src}\nreturn atlasMerged;`)();
  const textures = [{ version: 1 }, { version: 433 }];
  let rows;
  atlasMerged({ rows: 24, refresh: (a, b) => (rows = [a, b]) }, { _renderer: { _glyphRenderer: { value: { _atlasTextures: textures } } } });
  assert.deepEqual(textures, [{ version: -1 }, { version: -1 }]);
  assert.deepEqual(rows, [0, 23]);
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
