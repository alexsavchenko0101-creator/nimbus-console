import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lstat, mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createAgentCommandProfileForTest, runAgentCommand } from '../../../../services/agent-command-sandbox.mjs';

test('isolated shell profile denies network and grants writes only to the staged workspace', () => {
  const profile = createAgentCommandProfileForTest({ workspaceRoot: '/tmp/agent-workspace', sourceRoot: '/Users/example/project', fullAccess: false });
  assert.match(profile, /\(deny default\)/);
  assert.doesNotMatch(profile, /\(allow network-outbound\)/);
  assert.match(profile, /\(allow file-write\* \(subpath "\/tmp\/agent-workspace"\)\)/);
  assert.doesNotMatch(profile, /\(allow file-write\* \(subpath "\/Users\/example\/project"\)\)/);
});

test('full shell profile grants outbound network while keeping writes staged', () => {
  const profile = createAgentCommandProfileForTest({ workspaceRoot: '/tmp/agent-workspace', sourceRoot: '/Users/example/project', fullAccess: true });
  assert.match(profile, /\(allow network-outbound\)/);
  assert.match(profile, /\(allow file-read\* \(subpath "\/"\)\)/);
  assert.match(profile, /\(allow file-write\* \(subpath "\/tmp\/agent-workspace"\)\)/);
  assert.doesNotMatch(profile, /\(allow file-write\* \(subpath "\/Users\/example\/project"\)\)/);
});

test('macOS sandbox permits staged writes and blocks adjacent writes in both modes', { skip: process.platform !== 'darwin' }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'nimbus-agent-sandbox-test-'));
  const canonicalRoot = await realpath(root);
  const workspace = join(canonicalRoot, 'workspace');
  const source = join(canonicalRoot, 'source');
  await mkdir(workspace, { mode: 0o700 });
  await mkdir(source, { mode: 0o700 });
  t.after(() => rm(canonicalRoot, { recursive: true, force: true }));

  for (const accessMode of ['isolated', 'full']) {
    const result = await runAgentCommand({
      command: '/usr/bin/touch inside.txt; /usr/bin/touch ../outside.txt; /usr/bin/touch ../source/escape.txt',
      workspaceRoot: workspace,
      sourceRoot: source,
      accessMode,
      timeoutMs: 10_000
    });
    assert.match(result, /Exit code:/);
    assert.ok((await lstat(join(workspace, 'inside.txt'))).isFile());
    await assert.rejects(lstat(join(canonicalRoot, 'outside.txt')));
    await assert.rejects(lstat(join(source, 'escape.txt')));
    await rm(join(workspace, 'inside.txt'));
  }
});

test('timeout force-kills a shell process tree that ignores SIGTERM', { skip: process.platform !== 'darwin' }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'nimbus-agent-sandbox-timeout-'));
  const workspace = join(await realpath(root), 'workspace');
  await mkdir(workspace, { mode: 0o700 });
  t.after(() => rm(root, { recursive: true, force: true }));
  const pidPath = join(workspace, 'child.pid');
  const command = `${process.execPath} -e 'require("fs").writeFileSync(${JSON.stringify(pidPath)},String(process.pid));process.on("SIGTERM",()=>{});setInterval(()=>{},1000)'`;
  await assert.rejects(runAgentCommand({ command, workspaceRoot: workspace, accessMode: 'isolated', timeoutMs: 200 }), /лимит 5 минут/);
  const pid = Number(await readFile(pidPath, 'utf8'));
  assert.ok(Number.isInteger(pid) && pid > 1);
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.throws(() => process.kill(pid, 0), error => error.code === 'ESRCH');
});
