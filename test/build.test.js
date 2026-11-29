import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

// A rebuilt Jo.app waits on Gatekeeper at its next launch (0.3 to 3 s), so `jo install` leaves the bundle alone
// when Jo.swift, the icon and the script are what it was built from.
test('mac/build.sh keeps a bundle built from the same sources', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jo-build-'));
  try {
    const app = path.join(dir, 'Jo.app');
    const build = () => execFileSync(new URL('../mac/build.sh', import.meta.url).pathname, [app], { encoding: 'utf8' });
    assert.match(build(), /^built /);
    const exe = path.join(app, 'Contents', 'MacOS', 'Jo');
    const before = fs.statSync(exe);
    assert.match(build(), /^unchanged /);
    const after = fs.statSync(exe);
    assert.equal(after.ino, before.ino);
    assert.equal(after.mtimeMs, before.mtimeMs);
    execFileSync('codesign', ['--verify', '--strict', app]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
