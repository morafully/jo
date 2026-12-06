import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// A row marked 处理中 or 失败 by hand keeps its mark, but a turn that ended while you were away still shows as
// done or failed until you look; then the mark comes back.
test('a hand mark gives way to a turn that ended unseen, and comes back once you look', () => {
  const app = fs.readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  const src = app.match(/function indicator\(node, s\) \{[\s\S]*?\n\}/)[0];
  const indicator = new Function('autoResume', 'resume', `${src}\nreturn indicator;`)(false, () => {});
  const show = (s) => {
    const node = {};
    indicator(node, s);
    return [node.className, node.title];
  };

  assert.deepEqual(show({ mark: 'processing', state: 'done', unread: true }), ['ind done', '完成了，还没看']);
  assert.deepEqual(show({ mark: 'processing', state: 'error', unread: true, msg: '' }), ['ind error', '出错了']);
  assert.deepEqual(show({ mark: 'failed', state: 'done', unread: true }), ['ind done', '完成了，还没看']);
  assert.deepEqual(show({ mark: 'processing', state: 'done', unread: false }), ['ind working', '标为处理中']);
  assert.deepEqual(show({ mark: 'failed', state: 'idle', unread: false }), ['ind error', '标为失败']);
  assert.deepEqual(show({ mark: 'processing', state: 'working', unread: false }), ['ind working', '标为处理中']);
  assert.deepEqual(show({ mark: 'processing', state: 'blocked', unread: true, msg: '等你授权' }), ['ind blocked', '等你授权']);
});
