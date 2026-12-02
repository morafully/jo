import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const app = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');

// The sidebar's + (⌘T, ⌘N, the ⌄ list, a phone's ＋ 新建) starts a session under the current one; a phone's list
// shows none, so under the one opened last. A project's + starts it first in its group, as `after: null`.
test('a new session goes under the current one, or first in its group from a project’s +', async () => {
  const src = app.match(/async function create\([\s\S]*?\n\}/)[0];
  const make = ({ current, onPhone, last }) => {
    const sent = [];
    const deps = {
      current,
      phone: () => onPhone,
      store: { get: (k) => (k === 'current' ? last : null) },
      view: null,
      api: (p, body) => (sent.push(body.after), Promise.resolve({ id: 'new' })),
      select() {},
      toast(e) {
        throw e;
      },
    };
    const create = new Function(...Object.keys(deps), `let pending;\n${src}\nreturn create;`)(...Object.values(deps));
    return { create, sent };
  };

  const desk = make({ current: 'a', onPhone: false, last: 'a' });
  await desk.create({ cwd: '/p' });
  // The dialog passes what opened it: unset from the sidebar's +, null from a project's.
  await desk.create({ cwd: '/p', after: undefined });
  await desk.create({ cwd: '/p', after: null });
  assert.deepEqual(desk.sent, ['a', 'a', null]);

  const list = make({ current: null, onPhone: true, last: 'b' });
  await list.create({ cwd: '/p' });
  await list.create({ cwd: '/p', after: null });
  assert.deepEqual(list.sent, ['b', null]);

  assert.match(app, /phone\(\) \? openNew\(g\.root, null\) : create\(\{ cwd: g\.root, after: null \}\)/);
});
