import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const app = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
const fn = (name) => app.match(new RegExp(`function ${name}\\([^)]*\\) \\{[\\s\\S]*?\\n\\}`))[0];

// Typing Chinese, the Enter that picks a candidate reaches the field too: as isComposing in Chrome, and in the Mac
// app's WebKit after compositionend, with only keyCode 229 to tell. Neither may save or cancel; the Enter after does.
test('an IME’s Enter neither saves nor cancels a rename', () => {
  const cases = {
    rename: [{ rows: new Map([['s', { querySelector: () => ({ replaceWith() {} }) }]]), sessions: [{ id: 's', bare: '旧' }] }, ['s']],
    renameGroup: [{ heads: new Map([['g', { replaceWith() {} }]]), groupLabel: () => '旧' }, [{ name: 'g' }]],
    editDivider: [{}, [{ replaceChildren() {} }, { id: 'd', text: '旧' }]],
  };
  for (const [name, [own, args]] of Object.entries(cases)) {
    const input = { value: '', focus() {}, select() {}, replaceWith() {} };
    const saved = [];
    const deps = {
      ...own,
      el: () => input,
      api: (path, body) => (saved.push(body), Promise.resolve()),
      render() {},
      // The field in the row is the desktop's; a phone renames in a sheet.
      phone: () => false,
      toast() {},
      view: null,
      editing: null,
      structure: '',
    };
    new Function(...Object.keys(deps), `${fn(name)}\nreturn ${name};`)(...Object.values(deps))(...args);
    const key = (e) => input.onkeydown({ stopPropagation() {}, keyCode: 0, isComposing: false, ...e });

    input.value = '新';
    key({ key: 'Enter', isComposing: true });
    key({ key: 'Enter', keyCode: 229 });
    key({ key: 'Escape', keyCode: 229 });
    assert.equal(saved.length, 0, name);
    key({ key: 'Enter', keyCode: 13 });
    assert.equal(saved.length, 1, name);
  }
});
