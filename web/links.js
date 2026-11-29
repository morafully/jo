// Links in terminal text, put back together where a program split them over rows: a soft wrap,
// a cell of a box-drawn table (Claude's markdown tables), or a paragraph an agent broke by hand at
// its right edge. Rows come in as one character per cell, with TAIL for the right half of a wide
// character, so an index into a row is its column.

export const TAIL = '\0';
const URL_CHAR = /[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]/;
// CJK ideographs and TAIL keep 文档/调研.md whole; CJK punctuation (，。）) ends a path.
const PATH_CHAR = /[A-Za-z0-9\-._~/@+%:㐀-鿿豈-﫿\0]/;
const BARS = '│┃║|';
const SCHEME = /https?:\/\//gi;
const EXT = /[^./]\.(md|markdown|txt|json|jsonl|js|mjs|cjs|ts|tsx|jsx|py|ipynb|sh|zsh|go|rs|swift|c|h|cc|cpp|hpp|m|java|kt|rb|php|lua|css|scss|html|vue|svelte|yml|yaml|toml|ini|conf|xml|csv|tsv|sql|log|lock|diff|patch|plist|pdf|png|jpe?g|gif|svg|webp)$/i;

const blank = (text, from, to) => text.slice(from, to).trim() === '';

function runsOf(text, re) {
  const runs = [];
  for (let x = 0; x < text.length; x++) {
    if (!re.test(text[x])) continue;
    let e = x;
    while (e + 1 < text.length && re.test(text[e + 1])) e++;
    let L = x - 1;
    while (L >= 0 && !BARS.includes(text[L])) L--;
    let R = e + 1;
    while (R < text.length && !BARS.includes(text[R])) R++;
    runs.push({ start: x, end: e, text: text.slice(x, e + 1), cell: L >= 0 && R < text.length ? { L, R } : null });
    x = e;
  }
  return runs;
}

// The run on the row below that carries on `run`, if the program broke it there.
function next(o, y, run) {
  const row = o.get(y);
  const below = o.get(y + 1);
  if (!row || !below) return null;
  const cols = row.text.length;
  let b = null;
  if (below.wrapped) {
    // Soft wrap: the run reaches the last column and the row below picks up at its first.
    b = run.end === cols - 1 ? o.runs(y + 1)[0] : null;
    if (b?.start !== 0) b = null;
  } else if (run.cell) {
    // Table: the run fills its cell up to the padding, and the same cell below goes on with it.
    const { L, R } = run.cell;
    if (R - 1 - run.end > 1 || !blank(row.text, run.end + 1, R)) return null;
    if (!BARS.includes(below.text[L]) || !BARS.includes(below.text[R])) return null;
    b = o.runs(y + 1).find((r) => r.start > L && r.end < R);
    if (b && (b.cell?.L !== L || b.cell?.R !== R || !blank(below.text, L + 1, b.start))) b = null;
  } else if (o.paragraph) {
    // Hand-wrapped paragraph: the run ends at the right edge, the next row goes on after its indent.
    if (cols - 1 - run.end > o.edge || !blank(row.text, run.end + 1, cols)) return null;
    b = o.runs(y + 1)[0];
    if (b && (b.cell || !blank(below.text, 0, b.start))) b = null;
  }
  // A row that starts a new address is not the end of the one above.
  return b && !/^https?:\/\//i.test(b.text) ? b : null;
}

function prev(o, y, run) {
  for (const a of o.runs(y - 1)) if (next(o, y - 1, a)?.start === run.start) return a;
  return null;
}

function setup(get, re, opts) {
  const cache = new Map();
  const o = {
    get: (y) => {
      if (!cache.has(y)) cache.set(y, get(y) || null);
      return cache.get(y);
    },
    runs: (y) => {
      const row = o.get(y);
      if (!row) return [];
      if (!row.runs) row.runs = runsOf(row.text, re);
      return row.runs;
    },
    edge: opts.edge ?? 1,
    limit: opts.limit ?? 64,
    paragraph: opts.paragraph,
  };
  return o;
}

// Every piece of the broken-up token that `run` on row y belongs to, top to bottom, and where `run` sits in it.
function chain(o, y, run) {
  const list = [{ ...run, y }];
  for (let r = run, ry = y; list.length < o.limit && (r = prev(o, ry, r)); ) list.unshift({ ...r, y: --ry });
  const at = list.length - 1;
  for (let r = run, ry = y; list.length < o.limit && (r = next(o, ry, r)); ) list.push({ ...r, y: ++ry });
  const offset = list.slice(0, at).reduce((n, c) => n + c.text.length, 0);
  return { text: list.map((c) => c.text).join(''), offset, last: list[list.length - 1] };
}

// Trailing punctuation belongs to the sentence, and a closing bracket only if the address opened one.
function trimUrl(u) {
  for (;;) {
    const c = u[u.length - 1];
    const unbalanced = (open, close) => c === close && u.split(close).length > u.split(open).length;
    if (".,;:!?'\"*".includes(c) || unbalanced('(', ')') || unbalanced('[', ']')) u = u.slice(0, -1);
    else return u;
  }
}

// The part of [s, e) of the whole token that lies in `run`, as columns on its row.
function span(run, offset, s, e) {
  const a = Math.max(s, offset);
  const b = Math.min(e, offset + run.text.length);
  return a < b ? { start: run.start + a - offset, end: run.start + b - offset - 1 } : null;
}

// http(s) addresses touching row y: [{ start, end, url }], columns inclusive on that row.
// get(y) gives { text, wrapped } for a row, or nothing past the buffer; opts.edge is how many blank
// columns a full row may leave at its end (Claude leaves one).
export function urlsAt(get, y, opts = {}) {
  const o = setup(get, URL_CHAR, { ...opts, paragraph: true });
  const out = [];
  for (const run of o.runs(y)) {
    const { text, offset } = chain(o, y, run);
    const starts = [...text.matchAll(SCHEME)].map((m) => m.index);
    starts.forEach((s, i) => {
      const url = trimUrl(text.slice(s, starts[i + 1] ?? text.length));
      if (!/^https?:\/\/[^/?#]/i.test(url)) return;
      const at = span(run, offset, s, s + url.length);
      if (at) out.push({ ...at, url });
    });
  }
  return out;
}

export function isPath(p) {
  if (p.includes('://')) return false;
  if (p.startsWith('~/')) return p.length > 2;
  if (p.startsWith('/')) return p.length > 1 && (p.indexOf('/', 1) > 1 || EXT.test(p));
  if (p.startsWith('./') || p.startsWith('../')) return /[^./]/.test(p);
  return EXT.test(p);
}

// File paths touching row y: [{ start, end, path, line }]. Only soft wraps and table cells join
// pieces: CJK prose often fills a row to the edge, and the next row's first word is not its tail.
// With opts.paragraph a row broken by hand at its edge joins too (Claude breaks a long path that way),
// and the caller asks the disk which reading names a file.
export function pathsAt(get, y, opts = {}) {
  const o = setup(get, PATH_CHAR, { paragraph: false, ...opts });
  const out = [];
  for (const run of o.runs(y)) {
    const { text, offset } = chain(o, y, run);
    let e = text.length;
    while (e > 0 && '.:'.includes(text[e - 1])) e--;
    // file.js:42 or file.js:42:7, as compilers and agents cite a line.
    const tail = /:(\d+)(?::\d+)?$/.exec(text.slice(0, e));
    const end = tail ? tail.index : e;
    const path = text.slice(0, end).replaceAll(TAIL, '');
    if (!isPath(path)) continue;
    const at = span(run, offset, 0, e);
    if (at) out.push({ ...at, path, line: tail ? Number(tail[1]) : null });
  }
  return out;
}

// A name with spaces in it, as ls and agents print one unquoted: an absolute path (whole across a wrap)
// with the runs after its last piece one space apart, each longer one a candidate [{ start, end, path,
// line }] on row y. Only the disk can say which is a file, so the caller asks it.
export function spacedPathsAt(get, y, most = 4) {
  const o = setup(get, PATH_CHAR, { paragraph: false });
  const out = [];
  for (const run of o.runs(y)) {
    const { text, last } = chain(o, y, run);
    if (!text.startsWith('/') && !text.startsWith('~/')) continue;
    const row = o.get(last.y);
    const runs = o.runs(last.y);
    const i = runs.findIndex((r) => r.start === last.start);
    let whole = text;
    for (let j = i + 1; j < runs.length && j <= i + most && runs[j].start === runs[j - 1].end + 2 && row.text[runs[j].start - 1] === ' '; j++) {
      whole += ' ' + runs[j].text;
      let e = whole.length;
      while (e > 0 && '.:'.includes(whole[e - 1])) e--;
      const tail = /:(\d+)(?::\d+)?$/.exec(whole.slice(0, e));
      const end = last.y === y ? runs[j].end - (whole.length - e) : run.end;
      out.push({ start: run.start, end, path: whole.slice(0, tail ? tail.index : e).replaceAll(TAIL, ''), line: tail ? Number(tail[1]) : null });
    }
  }
  return out;
}

// The longest of the candidates that do not overlap, longer first: a file named with a space wins
// over the two halves it was split into.
export function longestFirst(found) {
  const picked = [];
  for (const p of [...found].sort((a, b) => b.end - b.start - (a.end - a.start))) {
    if (!picked.some((q) => q.start <= p.end && p.start <= q.end)) picked.push(p);
  }
  return picked;
}

// A path as written in the terminal, made absolute against the session's folder (~ is left to the shell).
export function resolvePath(p, dir) {
  if (p.startsWith('/') || p.startsWith('~/')) return p;
  if (!dir?.startsWith('/')) return null;
  const parts = dir.split('/').filter(Boolean);
  for (const seg of p.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg && seg !== '.') parts.push(seg);
  }
  return '/' + parts.join('/');
}

// The pictures among files dropped on the Mac app, whose text is their paths joined by spaces, each with a
// backslash before what a shell reads specially. Claude turns these into [Image #N].
export function droppedImages(text) {
  return (text.match(/(?:\\.|[^\s\\])+/g) || []).map((p) => p.replace(/\\(.)/g, '$1')).filter((p) => /\.(png|jpe?g|gif|webp)$/i.test(p));
}
