// An agent's session on the phone as a conversation (server/chat.js), turn by turn as Persona's app shows it: what you
// asked on the right, the answer it ended on set as Markdown, and the steps between them one line until opened. The
// newest turns come first; older ones as you scroll up. The terminal stays attached underneath: the composer's text
// and keys still go to it.

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);

// Inline marks on escaped text: `code`, **bold**, [links](https://…) and bare addresses. Only web addresses become
// links; a file:// one reads as its name, as nothing on the phone opens it.
function inline(s) {
  return esc(s)
    .split(/(`[^`\n]+`)/)
    .map((part, i) => {
      if (i % 2) return `<code>${part.slice(1, -1)}</code>`;
      return part
        .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`)
        .replace(/\[([^\]\n]+)\]\((?:file:\/\/)?[^\s)]+\)/g, '$1')
        .replace(/(^|[\s(（])(https?:\/\/[^\s<]+[^\s<.,;:!?)\]）。，；])/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>')
        .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
    })
    .join('');
}

const LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const cells = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

// The Markdown agents write: paragraphs, headings, lists, quotes, code blocks and tables.
export function md(src) {
  const lines = String(src).replace(/\r/g, '').split('\n');
  const out = [];
  for (let i = 0; i < lines.length; ) {
    const l = lines[i];
    if (/^\s*```/.test(l)) {
      const code = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i]);
      i++;
      out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`);
    } else if (!l.trim()) i++;
    else if (/^#{1,6}\s/.test(l)) out.push(`<h4>${inline(lines[i++].replace(/^#+\s+/, ''))}</h4>`);
    else if (/^\s*\|/.test(l) && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] || '')) {
      const head = cells(l);
      const rows = [];
      for (i += 2; i < lines.length && /^\s*\|/.test(lines[i]); i++) rows.push(cells(lines[i]));
      // A short cell keeps to one line: a narrow screen would otherwise set a two-character word a character a line.
      const tr = (r, tag) => `<tr>${r.map((c) => `<${tag}${c.length <= 8 ? ' class="nw"' : ''}>${inline(c)}</${tag}>`).join('')}</tr>`;
      out.push(`<div class="tbl"><table><thead>${tr(head, 'th')}</thead><tbody>${rows.map((r) => tr(r, 'td')).join('')}</tbody></table></div>`);
    } else if (/^\s*>/.test(l)) {
      const q = [];
      for (; i < lines.length && /^\s*>/.test(lines[i]); i++) q.push(inline(lines[i].replace(/^\s*>\s?/, '')));
      out.push(`<blockquote>${q.join('<br>')}</blockquote>`);
    } else if (LIST.test(l)) {
      const ordered = /\d/.test(LIST.exec(l)[2]);
      const items = [];
      for (; i < lines.length && lines[i].trim(); i++) {
        const m = LIST.exec(lines[i]);
        if (m) items.push({ deep: m[1].length >= 2, text: m[3] });
        else if (items.length) items.at(-1).text += '\n' + lines[i].trim();
      }
      const li = items.map((x) => `<li${x.deep ? ' class="deep"' : ''}>${inline(x.text).replace(/\n/g, '<br>')}</li>`).join('');
      out.push(ordered ? `<ol>${li}</ol>` : `<ul>${li}</ul>`);
    } else {
      const p = [inline(lines[i++])];
      for (; i < lines.length && lines[i].trim() && !/^\s*(```|#{1,6}\s|>|\|)/.test(lines[i]) && !LIST.test(lines[i]); i++) p.push(inline(lines[i]));
      out.push(`<p>${p.join('<br>')}</p>`);
    }
  }
  return out.join('');
}

const node = (tag, cls, html) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html != null) n.innerHTML = html;
  return n;
};

// The last turns of the sessions opened lately, kept on the phone so one opens at once with what it showed, while the
// newest comes over the network (Persona's app keeps what it showed too). A few turns each, for the last 40.
const KEY = 'jo.chat:';
function remembered(id) {
  try {
    return JSON.parse(localStorage.getItem(KEY + id) || 'null');
  } catch {
    return null;
  }
}
function remember(id, turns) {
  try {
    const cut = (s) => (s && s.length > 4000 ? s.slice(0, 4000) + '…' : s);
    localStorage.setItem(KEY + id, JSON.stringify(turns.slice(-6).map((t) => ({ ...t, answer: cut(t.answer) }))));
    const ids = JSON.parse(localStorage.getItem(KEY) || '[]').filter((x) => x !== id);
    ids.push(id);
    for (const old of ids.splice(0, ids.length - 40)) localStorage.removeItem(KEY + old);
    localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {}
}

const toolNames = (t) => Object.entries(t.tools || {}).map(([n, c]) => (c > 1 ? `${n} ×${c}` : n)).join('、');

// The conversation of one session in `box`, over the phone's state socket (`send`); `receive` takes what comes back.
// `none` is told when the session has no agent's transcript to show (the agent quit): the terminal shows instead.
export function openChat(box, { id, send, none }) {
  let status = null;
  let more = false; // older turns to fetch
  let first = null; // where the oldest shown turn starts
  let asking = false; // an older page on its way
  let recent = []; // the newest turns, as kept on the phone
  const shown = new Map(); // a turn's start → its element
  const top = node('div', 'chat-more', '更早的对话…');
  const log = node('div', 'chat-log');
  const tail = node('div', 'chat-status');
  top.hidden = tail.hidden = true;
  box.replaceChildren(top, log, tail);
  box.classList.remove('empty');

  const near = () => box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  const toEnd = () => (box.scrollTop = box.scrollHeight);
  // Up near the top, the page before comes; read to the end, it stays at the end when the keyboard or the
  // composer takes room from below.
  let pinned = true;
  const older = () => {
    if (!more || asking || box.scrollTop > 400) return;
    asking = true;
    top.hidden = false;
    send({ t: 'chat', id, before: first, n: 10 });
  };
  const onScroll = () => ((pinned = near()), older());
  box.addEventListener('scroll', onScroll, { passive: true });
  const fit = new ResizeObserver(() => pinned && toEnd());
  fit.observe(box);

  function turnEl(t) {
    if (t.note) return node('div', 'note', esc(t.note));
    const el = node('div', 'turn');
    if (t.you) el.append(node('div', 'me', esc(t.you)));
    if (t.steps) {
      const d = node('details', 'proc');
      d.append(node('summary', null, `<span class="n">过程 · ${t.steps} 步</span><span class="last">${esc(toolNames(t))}</span>`), node('div', 'proc-body'));
      d.ontoggle = () => {
        if (!d.open || d.dataset.asked) return;
        d.dataset.asked = '1';
        d.lastChild.innerHTML = '<div class="wait">载入中…</div>';
        send({ t: 'chat-steps', id, at: t.at, end: t.end });
      };
      el.append(d);
    }
    if (t.answer) el.append(node('div', 'bot', md(t.answer)));
    el.turn = t;
    return el;
  }

  // A turn in its place: the one it was, or after the rest. Steps someone had open stay open (and come again).
  function place(t) {
    const el = turnEl(t);
    const old = shown.get(t.at);
    if (old) {
      const open = old.querySelector?.('details[open]');
      old.replaceWith(el);
      if (open) el.querySelector('details').open = true;
    } else log.append(el);
    shown.set(t.at, el);
  }

  // A turn's steps as they were: the words before the answer, and each tool on a line.
  function fill(m) {
    const el = shown.get(m.at);
    const body = el?.querySelector?.('.proc-body');
    if (!body) return;
    const items = m.items.filter((it) => it.k !== 'you');
    const last = items.map((it) => it.k).lastIndexOf('ai');
    if (last >= 0 && items[last].text === el.turn.answer) items.splice(last, 1);
    body.replaceChildren(
      ...items.map((it) =>
        it.k === 'tool' ? node('div', 'tool', `<b>${esc(it.name)}</b> ${esc(it.what)}`) : it.k === 'ai' ? node('div', 'say', md(it.text)) : node('div', 'note', esc(it.text)),
      ),
    );
  }

  const kept = remembered(id);
  if (kept?.length) {
    for (const t of kept) place(t);
    toEnd();
  }
  box.classList.toggle('loading', !kept?.length);

  return {
    // What came back on the state socket for this session.
    receive(m) {
      if (m.t === 'chat-steps') return fill(m);
      if (m.none) return none?.();
      if (m.reset) {
        log.replaceChildren();
        shown.clear();
        for (const t of m.turns) place(t);
        recent = m.turns;
        asking = false;
        box.classList.remove('loading');
        toEnd();
      } else if (m.page) {
        asking = false;
        top.hidden = true;
        // Older turns go above without moving what is being read.
        const h = box.scrollHeight;
        const y = box.scrollTop;
        const at = log.firstChild;
        for (const t of m.turns) {
          if (shown.has(t.at)) continue;
          const el = turnEl(t);
          shown.set(t.at, el);
          log.insertBefore(el, at);
        }
        box.scrollTop = y + box.scrollHeight - h;
      } else if (m.live) {
        const stick = near();
        for (const t of m.live) {
          place(t);
          const i = recent.findIndex((x) => x.at === t.at);
          if (i >= 0) recent[i] = t;
          else recent.push(t);
        }
        recent = recent.slice(-10);
        if (stick) toEnd();
      }
      if (m.reset || m.page) ({ more, first } = m);
      if (m.reset || m.live) remember(id, recent);
      box.classList.toggle('empty', !log.childElementCount);
      older();
    },
    // Ask again for the newest: on opening, and when the state socket comes back.
    resume() {
      send({ t: 'chat', id, n: 10 });
    },
    // What the agent is doing now, under the last turn; null when it is not working.
    status(text) {
      if (text === status) return;
      const stick = near();
      status = text;
      tail.hidden = !text;
      tail.innerHTML = text ? `<i></i><i></i><i></i><span>${esc(text)}</span>` : '';
      if (stick) toEnd();
    },
    close() {
      send({ t: 'chat' });
      fit.disconnect();
      box.removeEventListener('scroll', onScroll);
      box.replaceChildren();
    },
  };
}
