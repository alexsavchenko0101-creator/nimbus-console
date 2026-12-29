import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { preparePty } from '../scripts/prepare-pty.mjs';

function fixture(t, ...files) {
  const root = mkdtempSync(new URL('./.pty-', import.meta.url));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const file of files) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, '', { mode: 0o644 });
  }
  return root;
}

for (const arch of ['x64', 'arm64']) {
  test(`linux-${arch} accepts a native node-pty build without spawn-helper`, t => {
    const root = fixture(t, 'build/Release/pty.node', 'prebuilds/darwin-arm64/spawn-helper');
    preparePty(root, 'linux', arch);
    assert.equal(statSync(join(root, 'prebuilds/darwin-arm64/spawn-helper')).mode & 0o111, 0);
  });

  test(`linux-${arch} makes the locally built helper executable when no prebuild exists`, t => {
    const helper = 'build/Release/spawn-helper';
    const root = fixture(t, 'build/Release/pty.node', helper);
    preparePty(root, 'linux', arch);
    assert.equal(statSync(join(root, helper)).mode & 0o777, 0o755);
  });
}

for (const [platform, arch] of [
  ['linux', 'x64'],
  ['linux', 'arm64'],
  ['darwin', 'arm64'],
]) {
  test(`${platform}-${arch} prefers the matching prebuilt helper over build/Release`, t => {
    const dir = `prebuilds/${platform}-${arch}`;
    const helper = `${dir}/spawn-helper`;
    const fallback = 'build/Release/spawn-helper';
    const root = fixture(t, `${dir}/pty.node`, helper, fallback);
    preparePty(root, platform, arch);
    assert.equal(statSync(join(root, helper)).mode & 0o777, 0o755);
    assert.equal(statSync(join(root, fallback)).mode & 0o111, 0);
  });
}

test('macOS still requires spawn-helper', t => {
  const root = fixture(t, 'build/Release/pty.node');
  assert.throws(() => preparePty(root, 'darwin', 'arm64'), /spawn-helper/);
});

test('a different architecture cannot supply the required native module', t => {
  const root = fixture(t, 'prebuilds/linux-x64/pty.node');
  assert.throws(() => preparePty(root, 'linux', 'arm64'), /pty\.node/);
});
