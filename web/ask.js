// The choices of a dialog an agent waits on, read from the bottom of its screen, so a phone can answer with one
// tap: Claude's and Codex's numbered lists (❯ 1. Yes / › 1. Yes, proceed (y)) and Claude's unnumbered ones (its
// folder-trust question). Only a list whose shape is certain counts; anything else leaves the keys to answer.
const MARK = /^(\s*)([❯›▸➤▶])\s+(\S.*)$/;
const NUMBERED = /^(\s*)(?:[❯›▸➤▶]\s+)?(\d{1,2})[.)]\s+(\S.*)$/;
const HINT = /enter to (confirm|select|continue)|press enter|↑\/↓|esc to cancel/i;
const RULE = /^\s*[─━╌┄-]{8,}\s*$/;
// A rule with words in it: Claude's bottom edge, with the session's name.
const EDGE = /^\s*[─━╌┄]{4,}.*[─━╌┄]\s*$/;
// A list that ticks several (☐ / [ ]) is answered by space and tab, not by picking one.
const TICK = /^(\[[ x✓✔]\]|[☐☑◯◉○●])/;
// An agent's empty input box: what is above it is the conversation, not a dialog.
const PROMPT = /^\s*[❯›]\s*$/;
const indent = (l) => l.length - l.trimStart().length;
// The columns a row takes on screen: CJK and full-width characters take two.
const WIDE = /[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua000-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/u;
const width = (s) => [...s].reduce((w, c) => w + (WIDE.test(c) || c.codePointAt(0) > 0xffff ? 2 : 1), 0);
// Whether a row ran to the screen's edge, so the next one carries it on.
const full = (r, cols) => width(r) >= cols - 12;

// `lines`: the screen's rows, top to bottom; `cols`: its width, which tells a wrapped label from a description.
export function askOf(lines, cols = 80) {
  // A screen taller than what is on it ends in blank rows over Claude's bottom edge: the dialog is the last thing
  // drawn, not the last row.
  let end = lines.length;
  while (end > 0 && (!lines[end - 1].trim() || EDGE.test(lines[end - 1]) || RULE.test(lines[end - 1]))) end--;
  const rows = lines.slice(Math.max(0, end - 40), end).map((l) => l.trimEnd());
  let m = -1;
  for (let i = rows.length - 1; i >= 0 && m < 0; i--) if (MARK.test(rows[i])) m = i;
  if (m < 0 || rows.slice(m + 1).some((r) => PROMPT.test(r))) return null;
  const at = rows[m].match(NUMBERED);
  const list = at ? numbered(rows, m, at, cols) : plain(rows, m);
  if (!list || list.options.length < 2 || list.options.some((o) => TICK.test(o.label))) return null;
  const top = list.first;
  let q = -1;
  for (let i = top - 1; i >= Math.max(0, top - 10) && q < 0; i--) if (/[?？]$/.test(rows[i].trim()) && !RULE.test(rows[i])) q = i;
  // A question wrapped on a narrow screen starts on the rows above it that ran to the edge.
  let asked = q < 0 ? '' : rows[q].trim();
  let qs = q;
  for (let i = q - 1; i >= 0 && rows[i].trim() && !RULE.test(rows[i]) && full(rows[i], cols); i--) {
    asked = rows[i].trim() + joiner(rows[i], cols) + asked;
    qs = i;
  }
  const question = q < 0 ? null : asked.replace(/^[^\p{L}\p{N}]+/u, '');
  return { question, context: q < 0 ? [] : contextOf(rows, qs, q, top), options: list.options, selected: list.options.findIndex((o) => o.selected), numbered: Boolean(at) };
}

// What the question is about, when the dialog sets it apart: the lines between it and the choices (Codex's
// command), or the block ruled off right above it (Claude's command, between its dashed lines; its plan, past a
// second rule).
// `qs`…`q`: the question's rows, from its first to its last.
function contextOf(rows, qs, q, top) {
  const between = rows.slice(q + 1, top).map((r) => r.trim()).filter(Boolean);
  if (between.length) return clip(between);
  let i = qs - 1;
  while (i >= 0 && !rows[i].trim()) i--;
  if (i < 0 || !RULE.test(rows[i])) return [];
  const block = [];
  for (let j = i - 1; j >= Math.max(0, i - 40); j--) {
    if (RULE.test(rows[j])) {
      if (block.length) return clip(block.reverse());
    } else if (rows[j].trim()) block.push(rows[j].trim());
  }
  return [];
}
const clip = (lines) => (lines.length > 6 ? [...lines.slice(0, 5), '…'] : lines);

// 1. … n. in one column, the marked one among them. A line indented under one carries its label on when the label
// ran to the screen's edge (Claude wraps it there), and describes it otherwise (AskUserQuestion's second lines);
// words set off in a column on the same line describe it too (Codex's model list).
function numbered(rows, m, at, cols) {
  const col = rows[m].indexOf(at[2], at[1].length);
  const options = [];
  let first = -1;
  let last = null;
  let prev = '';
  for (let i = Math.max(0, m - 30); i < rows.length; i++) {
    const r = rows[i];
    const o = r.match(NUMBERED);
    const n = o && r.indexOf(o[2], o[1].length) === col ? Number(o[2]) : 0;
    // A list that starts again lower down is the one on screen now.
    if (n === 1) (options.length = 0), (first = i);
    if (n && n === options.length + 1) {
      const [label, detail = ''] = o[3].trim().split(/\s{2,}/, 2);
      last = { n, label, detail, selected: MARK.test(r) };
      options.push(last);
    } else if (last && r.trim() && indent(r) > col && !RULE.test(r)) {
      if (!last.detail && full(prev, cols)) last.label += joiner(prev, cols) + r.trim();
      else last.detail = last.detail ? last.detail + ' ' + r.trim() : r.trim();
    } else if (last && r.trim() && !RULE.test(r)) last = null;
    prev = r;
  }
  if (!options.some((o) => o.selected)) return null;
  return { first, options };
}

// A row cut at the very edge inside a path or a word goes on without a space; one broken between words, with one.
function joiner(prev, cols) {
  if (/[\p{Script=Han}，。、；：]$/u.test(prev)) return '';
  return width(prev) >= cols - 1 && /\/\S*$/.test(prev) ? '' : ' ';
}

// Lines that start where the marked one's words do, next to it, with the dialog's hint under them.
function plain(rows, m) {
  const mm = rows[m].match(MARK);
  const col = rows[m].length - mm[3].length;
  const same = (r) => r.trim() && indent(r) === col;
  let a = m;
  let b = m;
  while (a > 0 && same(rows[a - 1])) a--;
  while (b < rows.length - 1 && same(rows[b + 1])) b++;
  const hint = rows.slice(b + 1, b + 4).some((r) => HINT.test(r));
  if (!hint) return null;
  const options = [];
  for (let i = a; i <= b; i++) options.push({ n: null, label: i === m ? mm[3].trim() : rows[i].trim(), detail: '', selected: i === m });
  return { first: a, options };
}

// Which dialog it is, by its words and what it asks about (Codex asks the same of every command): an answer goes
// only to the one it was picked on.
export const askKey = (id, ask) => [id, ask.question, ...ask.context, ...ask.options.map((o) => o.label)].join('\n');

// What picking option `k` takes: the arrows from the marked one to it, then Enter, as each list takes them.
export function answerKeys(ask, k, appCursor = false) {
  const d = k - ask.selected;
  const arrow = (appCursor ? '\x1bO' : '\x1b[') + (d > 0 ? 'B' : 'A');
  return [...Array(Math.abs(d)).fill(arrow), '\r'];
}
