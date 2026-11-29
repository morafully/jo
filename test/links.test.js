import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TAIL, urlsAt, pathsAt, spacedPathsAt, longestFirst, isPath, resolvePath, droppedImages } from '../web/links.js';

// Screen rows as the terminal holds them: one character per cell, a wide character's right half as TAIL.
const wide = (ch) => /[⺀-鿿가-힯豈-﫿＀-｠]/.test(ch);
function screen(cols, lines) {
  const rows = lines.map((l) => {
    const wrapped = l.startsWith('\t');
    let text = '';
    for (const ch of wrapped ? l.slice(1) : l) text += wide(ch) ? ch + TAIL : ch;
    assert.ok(text.length <= cols, `row too long: ${l}`);
    return { text: text.padEnd(cols), wrapped };
  });
  return (y) => rows[y];
}
const urls = (get, y) => urlsAt(get, y).map(({ start, end, url }) => [start, end, url]);

const URL = 'https://example.com/docs/a-very-long-path/segment?query=1&other=two#frag';

test('a soft-wrapped address is one link on either row', () => {
  // 40 columns: the address runs to the last column, and the row below carries on (isWrapped).
  const head = 'see ' + URL.slice(0, 36);
  const get = screen(40, [head, '\t' + URL.slice(36) + ' ok']);
  assert.deepEqual(urls(get, 0), [[4, 39, URL]]);
  assert.deepEqual(urls(get, 1), [[0, URL.length - 37, URL]]);
});

test('an address broken inside a Claude table cell joins down the same column', () => {
  const get = screen(60, [
    '┌──────┬────────────────────────────┐',
    '│ 名称 │ 链接                       │',
    '├──────┼────────────────────────────┤',
    '│ 文档 │ https://example.com/docs/a │',
    '│      │ -very-long-path/segment?qu │',
    '│      │ ery=1&other=two#frag       │',
    '└──────┴────────────────────────────┘',
  ]);
  for (const y of [3, 4, 5]) {
    const [[start, , url]] = urls(get, y);
    assert.equal(url, URL);
    assert.equal(start, 9);
  }
  assert.deepEqual(urls(get, 3)[0].slice(0, 2), [9, 34]);
  assert.deepEqual(urls(get, 5)[0].slice(0, 2), [9, 28]);
  assert.deepEqual(urls(get, 1), []);
});

test('a hand-wrapped paragraph joins at the right edge, after the indent', () => {
  const get = screen(40, [
    '⏺ 链接：' + URL.slice(0, 32),
    '  ' + URL.slice(32, 70),
    '  ' + URL.slice(70) + '，打开看看',
  ]);
  for (const y of [0, 1, 2]) assert.equal(urls(get, y)[0][2], URL);
  assert.deepEqual(urls(get, 1)[0].slice(0, 2), [2, 39]);
});

// As Claude Code 2.1.311 drew them at 80 columns (the prompt echo, then its markdown table).
const CLAUDE_URL = 'https://github.com/xtermjs/xterm.js/blob/master/src/browser/Linkifier.ts?plain=1&utm_source=local_terminal&utm_medium=markdown_table&utm_campaign=long_url_wrap_check&session=abcdefghijklmnopqrstuvwxyz0123456789#L120-L180';
const CLAUDE_ROWS = [
  '❯ 用 markdown 表格列出这个链接：https://github.com/xtermjs/xterm.js/blob/master',
  '  /src/browser/Linkifier.ts?plain=1&utm_source=local_terminal&utm_medium=markdo',
  '  wn_table&utm_campaign=long_url_wrap_check&session=abcdefghijklmnopqrstuvwxyz0',
  '  123456789#L120-L180',
  '  ├─────┼───────────────────────────────────────────────────────────────────┤',
  '  │ 完  │ https://github.com/xtermjs/xterm.js/blob/master/src/browser/Linki │',
  '  │ 整  │ fier.ts?plain=1&utm_source=local_terminal&utm_medium=markdown_tab │',
  '  │ 链  │ le&utm_campaign=long_url_wrap_check&session=abcdefghijklmnopqrstu │',
  '  │ 接  │ vwxyz0123456789#L120-L180                                         │',
  '  ├─────┼───────────────────────────────────────────────────────────────────┤',
];

test("Claude's own wrapping: every piece of the prompt echo and of the table cell is the whole address", () => {
  const get = screen(80, CLAUDE_ROWS);
  for (const y of [0, 1, 2, 3, 5, 6, 7, 8]) assert.equal(urls(get, y)[0]?.[2], CLAUDE_URL, `row ${y}`);
  assert.deepEqual(urls(get, 5)[0].slice(0, 2), [10, 74]);
  assert.deepEqual(urls(get, 4), []);
});

test('nothing joins unless the piece above fills its row or cell', () => {
  // Short of the edge: a word on the next row is not the address's tail.
  let get = screen(40, ['see https://example.com/a for', '  details']);
  assert.deepEqual(urls(get, 0), [[4, 24, 'https://example.com/a']]);
  // At the edge, but the next row opens with another address.
  get = screen(40, ['a https://example.com/aaaaaaaaaaaaaaaaaa', '  https://example.org/b']);
  assert.equal(urls(get, 0)[0][2], 'https://example.com/aaaaaaaaaaaaaaaaaa');
  assert.equal(urls(get, 1)[0][2], 'https://example.org/b');
  // A table cell below that holds words, not address characters.
  get = screen(40, ['│ https://example.com/abc │', '│ 说明文字                │']);
  assert.equal(urls(get, 0)[0][2], 'https://example.com/abc');
  // A cell with room left: the address ended there.
  get = screen(40, ['│ https://example.com/a   │', '│ b                       │']);
  assert.equal(urls(get, 0)[0][2], 'https://example.com/a');
});

test('sentence punctuation stays out, brackets the address opened stay in', () => {
  const get = screen(100, ['(see https://example.com/a). and "https://example.com/b", https://en.wikipedia.org/wiki/Foo_(bar)']);
  assert.deepEqual(urls(get, 0).map((u) => u[2]), ['https://example.com/a', 'https://example.com/b', 'https://en.wikipedia.org/wiki/Foo_(bar)']);
  const get2 = screen(60, ['x https://en.wikipedia.org/wiki/Foo_(bar)。']);
  assert.equal(urls(get2, 0)[0][2], 'https://en.wikipedia.org/wiki/Foo_(bar)');
  assert.deepEqual(urls(screen(20, ['https:// nothing']), 0), []);
});

test('file paths: absolute, home, relative with an extension, CJK names, a cited line', () => {
  const paths = (line) => pathsAt(screen(100, [line]), 0).map((p) => [p.path, p.line]);
  assert.deepEqual(paths('已写入 /Users/me/Projects/jo/README.md。'), [['/Users/me/Projects/jo/README.md', null]]);
  assert.deepEqual(paths('  ⎿  Wrote 12 lines to docs/design.md'), [['docs/design.md', null]]);
  assert.deepEqual(paths('⏺ Update(web/app.js)'), [['web/app.js', null]]);
  assert.deepEqual(paths('见 wiki/排障/raw数据抓取避坑.md，已沉淀'), [['wiki/排障/raw数据抓取避坑.md', null]]);
  assert.deepEqual(paths('~/notes and server/index.js:42:7: error'), [['~/notes', null], ['server/index.js', 42]]);
  assert.deepEqual(paths('and/or 1/2 /compact e.g. https://example.com/a.md'), []);
});

test('a path split by a table cell or a soft wrap is whole; a paragraph break is not joined', () => {
  let get = screen(30, ['│ wiki/排障/raw数据 │', '│ 抓取避坑.md       │']);
  assert.equal(pathsAt(get, 1)[0].path, 'wiki/排障/raw数据抓取避坑.md');
  get = screen(20, ['open /Users/me/Proje', '\tcts/x/README.md']);
  assert.equal(pathsAt(get, 1)[0].path, '/Users/me/Projects/x/README.md');
  get = screen(20, ['请把结果写到了：docs', 'a.md 里']);
  assert.deepEqual(pathsAt(get, 1).map((p) => p.path), ['a.md']);
});

test('a path Claude broke at the right edge joins when asked to, and the disk picks the reading', () => {
  // As Claude drew a long backup path in a list item: the first row runs to the edge, the rest goes on after the indent.
  const get = screen(40, ['- 旧包：/private/tmp/qa/b1994fde-3906-4', '  f02-bd3e/backup/Jo-old-name-v1.app。']);
  const whole = '/private/tmp/qa/b1994fde-3906-4f02-bd3e/backup/Jo-old-name-v1.app';
  for (const y of [0, 1]) assert.equal(pathsAt(get, y, { paragraph: true })[0].path, whole);
  assert.deepEqual(pathsAt(get, 1, { paragraph: true }).map((p) => [p.start, p.end]), [[2, 35]]);
  assert.equal(pathsAt(get, 0)[0].path, '/private/tmp/qa/b1994fde-3906-4');
  const onDisk = new Set([whole]);
  const picked = longestFirst([...pathsAt(get, 0), ...pathsAt(get, 0, { paragraph: true })].filter((p) => onDisk.has(p.path)));
  assert.deepEqual(picked.map((p) => p.path), [whole]);
});

test('isPath and resolvePath', () => {
  assert.ok(isPath('/tmp/x'));
  assert.ok(isPath('./run'));
  assert.ok(!isPath('/tmp'));
  assert.ok(!isPath('.md'));
  assert.equal(resolvePath('docs/a.md', '/Users/me/p'), '/Users/me/p/docs/a.md');
  assert.equal(resolvePath('../b/./c.js', '/Users/me/p'), '/Users/me/b/c.js');
  assert.equal(resolvePath('~/x.md', '/Users/me/p'), '~/x.md');
  assert.equal(resolvePath('a.md', undefined), null);
});

test('a file name with spaces: each longer prefix after an absolute path is a candidate, the longest file wins', () => {
  const get = screen(100, ['打开 /tmp/qa/QA 带空格.html 看看']);
  const spaced = spacedPathsAt(get, 0);
  assert.deepEqual(spaced.map((p) => p.path), ['/tmp/qa/QA 带空格.html', '/tmp/qa/QA 带空格.html 看看']);
  // Columns 5–26 (打开 is four): the candidate covers both halves, so a click on either opens the whole name.
  const singles = pathsAt(get, 0);
  assert.deepEqual(singles.map((p) => p.path), ['/tmp/qa/QA', '带空格.html']);
  const onDisk = new Set(['/tmp/qa/QA 带空格.html']);
  const picked = longestFirst([...spaced, ...singles].filter((p) => onDisk.has(p.path)));
  assert.deepEqual(picked.map((p) => [p.path, p.start, p.end]), [['/tmp/qa/QA 带空格.html', 5, 26]]);
  assert.deepEqual(spacedPathsAt(screen(60, ['/tmp/a.md:12 and more']), 0).map((p) => p.path), ['/tmp/a.md:12 and', '/tmp/a.md:12 and more']);
  assert.deepEqual(spacedPathsAt(screen(60, ['/tmp/a b.md:12']), 0).map((p) => [p.path, p.line]), [['/tmp/a b.md', 12]]);
  assert.deepEqual(spacedPathsAt(screen(60, ['docs/a b.md']), 0), []);
  assert.deepEqual(spacedPathsAt(screen(60, ['/tmp/a,b.md']), 0), []);
  // Wrapped first, then the space: both rows name the whole file.
  const wrap = screen(20, ['/Users/me/Projects/x', '\t/sub/QA 带空格.txt']);
  assert.deepEqual(spacedPathsAt(wrap, 0).map((p) => [p.path, p.start, p.end]), [['/Users/me/Projects/x/sub/QA 带空格.txt', 0, 19]]);
  assert.deepEqual(spacedPathsAt(wrap, 1).map((p) => [p.path, p.start, p.end]), [['/Users/me/Projects/x/sub/QA 带空格.txt', 0, 17]]);
});

test('files dropped on the Mac app: the pictures among them, unquoted as a shell reads them', () => {
  const lark = '/Users/me/Library/Application Support/LarkShell/images/img_v3_a.jpg';
  const quoted = '/Users/me/Library/Application\\ Support/LarkShell/images/img_v3_a.jpg /tmp/QA\\ 带空格.PNG /tmp/notes.md ';
  assert.deepEqual(droppedImages(quoted), [lark, '/tmp/QA 带空格.PNG']);
  assert.deepEqual(droppedImages('/tmp/a\\(1\\).webp '), ['/tmp/a(1).webp']);
  assert.deepEqual(droppedImages('/tmp/report.pdf '), []);
});
