import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askOf, askKey, answerKeys } from '../web/ask.js';

// Screens as Claude Code 2.1 and Codex draw them on a 60-column phone, copied from a live terminal.
const screen = (s) => {
  const rows = s.replace(/^\n/, '').split('\n');
  for (const r of rows) assert.ok([...r].length <= 60, `row too long: ${r}`);
  return rows;
};
const labels = (a) => a.options.map((o) => o.label);

test("Claude's folder-trust question: an unnumbered list over its hint", () => {
  const a = askOf(screen(`
 Claude Code'll be able to read, edit, and execute files
 here.

 Security guide

 ❯ No, exit
   Yes, I trust this folder

 Enter to confirm · Esc to cancel`), 60);
  assert.deepEqual(labels(a), ['No, exit', 'Yes, I trust this folder']);
  assert.equal(a.selected, 0);
  assert.equal(a.numbered, false);
  assert.equal(a.question, null);
  assert.deepEqual(answerKeys(a, 1), ['\x1b[B', '\r']);
  assert.deepEqual(answerKeys(a, 0), ['\r']);
});

test('AskUserQuestion: the question, each choice with its line under it, and the one past the rule', () => {
  const a = askOf(screen(`
❯ 请用 AskUserQuestion 工具问我一个问题："首页主色用哪种？"
  ，给三个选项：墨绿、暖灰、赭石，每个选项带一句简短说明。
────────────────────────────────────────────────────────────
 ☐ 主色

首页主色用哪种？

❯ 1. 墨绿
     沉稳内敛，显得自然、有质感。
  2. 暖灰
     低调百搭，能让商品图更突出。
  3. 赭石
     温暖复古，有手作感，辨识度高。
  4. Type something.
────────────────────────────────────────────────────────────
  5. Chat about this

Enter to select · ↑/↓ to navigate · Esc to cancel`), 60);
  assert.equal(a.question, '首页主色用哪种？');
  assert.deepEqual(a.context, []);
  assert.deepEqual(labels(a), ['墨绿', '暖灰', '赭石', 'Type something.', 'Chat about this']);
  assert.equal(a.options[1].detail, '低调百搭，能让商品图更突出。');
  assert.equal(a.selected, 0);
  assert.deepEqual(answerKeys(a, 2, true), ['\x1bOB', '\x1bOB', '\r']);
});

test("Claude's permission dialog: labels wrapped at the edge join up, a path without a space", () => {
  const a = askOf(screen(`
 Bash command
 创建空文件并查看其信息
╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌
 touch hello.txt && ls -l hello.txt
╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌
 Do you want to proceed?
 ❯ 1. Yes
   2. Yes, and always allow access to /Users/jo/Projects/aaa
      aa/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
      /web-shop from this project
   3. Yes, and switch to auto mode · auto mode handles these
      prompts for you
   4. No

 Esc to cancel · Tab to amend`), 60);
  assert.equal(a.question, 'Do you want to proceed?');
  assert.deepEqual(a.context, ['touch hello.txt && ls -l hello.txt']);
  assert.deepEqual(labels(a), [
    'Yes',
    `Yes, and always allow access to /Users/jo/Projects/aaaaa/${'b'.repeat(51)}/web-shop from this project`,
    'Yes, and switch to auto mode · auto mode handles these prompts for you',
    'No',
  ]);
  assert.ok(a.numbered);
  assert.deepEqual(answerKeys(a, 3), ['\x1b[B', '\x1b[B', '\x1b[B', '\r']);
});

test("Claude's plan approval: the plan, past the second rule, is what it asks about", () => {
  const a = askOf(screen(`
 ────────────────────────────────────────────────────────
  Ready to code?
  Here is Claude's plan:
 ╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌
  计划：新建 plan-ok.md
  步骤
  1. 用 Write 新建 plan-ok.md
  验证
 ╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌
 ────────────────────────────────────────────────────────
  Would you like to proceed?
  ❯ 1. Yes, and use auto mode
    2. Yes, manually approve edits
    3. Tell Claude what to change
       shift+tab to approve with this feedback`), 60);
  assert.equal(a.question, 'Would you like to proceed?');
  assert.deepEqual(a.context, ['计划：新建 plan-ok.md', '步骤', '1. 用 Write 新建 plan-ok.md', '验证']);
  assert.deepEqual(labels(a), ['Yes, and use auto mode', 'Yes, manually approve edits', 'Tell Claude what to change']);
  // On a phone the question wraps; the plan is still the block above all of it.
  const b = askOf(screen(`
 ──────────────────────────────────────────────
 ╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌
  计划：新建 plan-ok.md
 ╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌╌
 ──────────────────────────────────────────────
 Claude has written up a plan and is ready to
 execute. Would you like to proceed?
 ❯ 1. Yes, and use auto mode
   2. Yes, manually approve edits`), 46);
  assert.equal(b.question, 'Claude has written up a plan and is ready to execute. Would you like to proceed?');
  assert.deepEqual(b.context, ['计划：新建 plan-ok.md']);
});

test("Codex's approval: › marks the choice", () => {
  const a = askOf(screen(`
  Would you like to run the following command?

  $ touch /tmp/x

› 1. Yes, proceed (y)
  2. Yes, and don't ask again for this command (a)
  3. No, and tell Codex what to do differently (esc)

  Press enter to confirm or esc to cancel`), 60);
  assert.equal(a.question, 'Would you like to run the following command?');
  assert.deepEqual(a.context, ['$ touch /tmp/x']);
  assert.deepEqual(labels(a), ['Yes, proceed (y)', "Yes, and don't ask again for this command (a)", 'No, and tell Codex what to do differently (esc)']);
});

test("Codex's model list: what describes each one stands in a column on its line", () => {
  const a = askOf(screen(`
  Select Model and Effort
› 1. gpt-6-astra (default)  Previous generation model.
  2. gpt-5.6-sol            Legacy model for coding.
  3. gpt-5.6-luna           Legacy fast model.
  Press enter to confirm or esc to go back`), 60);
  assert.deepEqual(labels(a), ['gpt-6-astra (default)', 'gpt-5.6-sol', 'gpt-5.6-luna']);
  assert.equal(a.options[1].detail, 'Legacy model for coding.');
});

test("Codex's approval on a phone: the reason wraps, and the question is all of it", () => {
  const a = askOf(screen(`
  Would you like to run the following command?
  Environment: local
  Reason: 当前只读沙箱阻止创建文件，是否允许在
  当前目录运行 touch codex-ok.txt？
  $ touch codex-ok.txt
› 1. Yes, proceed (y)
  2. No, and tell Codex what to do differently (esc)
  Press enter to confirm or esc to cancel`), 46);
  assert.equal(a.question, 'Reason: 当前只读沙箱阻止创建文件，是否允许在当前目录运行 touch codex-ok.txt？');
  assert.deepEqual(a.context, ['$ touch codex-ok.txt']);
});

test('the same words over another command are another dialog', () => {
  const codex = (cmd) => askOf(screen(`
  Would you like to run the following command?

  $ ${cmd}

› 1. Yes, proceed (y)
  2. No, and tell Codex what to do differently (esc)

  Press enter to confirm or esc to cancel`), 60);
  assert.notEqual(askKey('t1', codex('ls')), askKey('t1', codex('rm -rf dist')));
});

test("a tall screen: the dialog is the last thing drawn, with blank rows and Claude's bottom edge under it", () => {
  const a = askOf([...screen(`
 ☐ 开会时间
明早几点开会？
❯ 1. 九点
  2. 十点
Enter to select · ↑/↓ to navigate · Esc to cancel`), ...Array(50).fill(''), '─'.repeat(36) + ' create-plan-ok-file ─', ''], 60);
  assert.deepEqual(labels(a), ['九点', '十点']);
  assert.equal(a.question, '明早几点开会？');
});

test('the marked one lower down: a list after another starts again at 1', () => {
  const a = askOf(screen(`
  1. 先跑测试
  2. 再提交
 Which one?
 ❯ 1. A
   2. B`), 60);
  assert.deepEqual(labels(a), ['A', 'B']);
  assert.equal(a.question, 'Which one?');
});

test('nothing to pick: a prompt, a reply with a numbered list, one choice, ticks', () => {
  // Claude's input box with words in it, and the reply above.
  assert.equal(askOf(screen(`
⏺ 两步：
  1. 先跑测试
  2. 再提交
────────────────────────────────────────────────────────────
❯ 好的，接着做
────────────────────────────────────────────────────────────`), 60), null);
  // The same words under one another, with no dialog's hint.
  assert.equal(askOf(screen(`
❯ 第一行
  第二行`), 60), null);
  assert.equal(askOf(screen(`
 ❯ 1. Only one

 Enter to confirm`), 60), null);
  assert.equal(askOf(screen(`
 ❯ 1. [ ] lint
   2. [x] test

 Enter to select · Esc to cancel`), 60), null);
  // The user's own numbered prompt in the conversation, over Claude's empty input box.
  assert.equal(askOf(screen(`
❯ 1. 跑测试
  2. 提交

⏺ 好的。
────────────────────────────────────────────────────────────
❯
────────────────────────────────────────────────────────────`), 60), null);
  assert.equal(askOf([], 60), null);
});
