import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { chmod, lstat, mkdir, mkdtemp, readFile, realpath, rm, symlink, truncate, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  applyAgentWorkspaceChanges,
  collectAgentWorkspaceDiff,
  createAgentWorkspace,
  createAgentWorkspaceFromFiles,
  preflightAgentWorkspaceChanges,
  prepareAgentWorkspaceChangesFromFiles
} from '../../../../services/agent-workspace.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'nimbus-agent-workspace-'));
  const source = join(root, 'project');
  const workspaces = join(root, 'runs');
  await mkdir(source);
  await mkdir(workspaces);
  t.after(() => rm(root, { recursive: true, force: true }));
  const workspace = join(workspaces, 'task-1');
  const create = () => createAgentWorkspace(source, workspace);
  return { root, source, workspace, create };
}

test('workspace copies regular files while excluding symlinks, secrets, and generated directories', async t => {
  const { source, workspace, create } = await fixture(t);
  await mkdir(join(source, '.git'));
  await mkdir(join(source, 'node_modules', 'pkg'), { recursive: true });
  await mkdir(join(source, 'src'));
  await mkdir(join(source, '.ssh'));
  await mkdir(join(source, 'build'));
  await mkdir(join(source, 'release'));
  await mkdir(join(source, 'releases'));
  await mkdir(join(source, 'desktop', 'staging'), { recursive: true });
  await writeFile(join(source, 'src', 'app.js'), 'export const value = 1;\n');
  await writeFile(join(source, '.env'), 'TOKEN=secret\n');
  await writeFile(join(source, '.env.example'), 'TOKEN=\n');
  await writeFile(join(source, 'settings.json'), '{"access_token":"ya29.exampleOAuthSecretValue123"}\n');
  await writeFile(join(source, 'private.pem'), 'private key');
  await writeFile(join(source, '.ssh', 'id_ed25519'), 'private key');
  await writeFile(join(source, '.git', 'config'), 'git internals');
  await writeFile(join(source, 'node_modules', 'pkg', 'index.js'), 'dependency');
  await writeFile(join(source, 'build', 'bundle.js'), 'generated');
  await writeFile(join(source, 'release', 'Nimbus.dmg'), 'artifact');
  await writeFile(join(source, 'releases', 'latest.zip'), 'artifact');
  await writeFile(join(source, 'desktop', 'staging', 'bundle.js'), 'staged artifact');
  const external = join(source, 'src', 'external-target.txt');
  await writeFile(external, 'external content');
  await symlink(external, join(source, 'src', 'linked.txt'));

  const result = await create();
  assert.equal(result.sourceRoot, await realpath(source));
  assert.equal(result.workspaceRoot, join(await realpath(join(source, '..')), 'runs', 'task-1'));
  assert.equal(await readFile(join(workspace, 'src', 'app.js'), 'utf8'), 'export const value = 1;\n');
  assert.equal(await readFile(join(workspace, '.env.example'), 'utf8'), 'TOKEN=\n');
  for (const path of ['.env', '.ssh', 'private.pem', 'settings.json', '.git', 'node_modules', 'build', 'release', 'releases', 'desktop/staging']) {
    await assert.rejects(lstat(join(workspace, path)));
  }
  await assert.rejects(lstat(join(workspace, 'src', 'linked.txt')));
  assert.equal(result.baseline.files['src/app.js'].sha256.length, 64);
  assert.equal(Buffer.from(result.baseline.files['src/app.js'].contentBase64, 'base64').toString('utf8'), 'export const value = 1;\n');
  assert.equal(Object.hasOwn(result.baseline.files, '.env'), false);
  assert.equal(Object.keys(JSON.parse(JSON.stringify(result.baseline.files))).length, Object.keys(result.baseline.files).length);
  const serializedBaseline = JSON.parse(JSON.stringify(result.baseline));
  assert.deepEqual(await collectAgentWorkspaceDiff(workspace, serializedBaseline), []);
});

test('diff reports added, modified, and deleted files with verifiable contents', async t => {
  const { source, workspace, create } = await fixture(t);
  await writeFile(join(source, 'modified.txt'), 'before');
  await writeFile(join(source, 'deleted.txt'), 'remove me');
  const { baseline } = await create();
  await writeFile(join(workspace, 'modified.txt'), 'after');
  await rm(join(workspace, 'deleted.txt'));
  await writeFile(join(workspace, 'added.txt'), 'new file');
  const diff = await collectAgentWorkspaceDiff(workspace, baseline);
  assert.deepEqual(diff.map(item => [item.path, item.status]), [
    ['added.txt', 'added'], ['deleted.txt', 'deleted'], ['modified.txt', 'modified']
  ]);
  const added = diff.find(item => item.path === 'added.txt');
  assert.equal(Buffer.from(added.contentBase64, 'base64').toString('utf8'), 'new file');
  assert.equal(diff.find(item => item.path === 'deleted.txt').contentBase64, null);
});

test('permission changes are included in diffs and source permission drift conflicts', async t => {
  const { source, workspace, create } = await fixture(t);
  await writeFile(join(source, 'script.sh'), '#!/bin/sh\nexit 0\n', { mode: 0o644 });
  const { baseline } = await create();
  await chmod(join(workspace, 'script.sh'), 0o755);
  const diff = await collectAgentWorkspaceDiff(workspace, baseline);
  assert.equal(diff[0].status, 'modified');
  assert.equal(diff[0].mode, 0o755);
  await chmod(join(source, 'script.sh'), 0o600);
  await assert.rejects(applyAgentWorkspaceChanges(source, workspace, baseline, ['script.sh']), /изменился после создания снимка/);
});

test('apply writes only selected paths and keeps all edits in the workspace until selection', async t => {
  const { source, workspace, create } = await fixture(t);
  await writeFile(join(source, 'change.txt'), 'original');
  await writeFile(join(source, 'delete.txt'), 'keep unless selected');
  const { baseline } = await create();
  await writeFile(join(workspace, 'change.txt'), 'agent result');
  await writeFile(join(workspace, 'new.txt'), 'new result');
  await rm(join(workspace, 'delete.txt'));

  assert.equal(await readFile(join(source, 'change.txt'), 'utf8'), 'original');
  const result = await applyAgentWorkspaceChanges(source, workspace, baseline, ['change.txt', 'new.txt']);
  assert.deepEqual(result.appliedPaths, ['change.txt', 'new.txt']);
  assert.equal(await readFile(join(source, 'change.txt'), 'utf8'), 'agent result');
  assert.equal(await readFile(join(source, 'new.txt'), 'utf8'), 'new result');
  assert.equal(await readFile(join(source, 'delete.txt'), 'utf8'), 'keep unless selected');
  assert.equal(await readFile(join(workspace, 'delete.txt'), 'utf8').catch(() => null), null);
});

test('local preflight returns only selected verified changes without writing source or workspace', async t => {
  const { source, workspace, create } = await fixture(t);
  await writeFile(join(source, 'change.txt'), 'original');
  await writeFile(join(source, 'delete.txt'), 'keep until apply');
  const { baseline } = await create();
  await writeFile(join(workspace, 'change.txt'), 'agent result');
  await writeFile(join(workspace, 'new.txt'), 'new result');
  await rm(join(workspace, 'delete.txt'));
  const workspaceBefore = await collectAgentWorkspaceDiff(workspace, baseline);

  const result = await preflightAgentWorkspaceChanges(source, workspace, baseline, ['change.txt', 'delete.txt']);
  assert.deepEqual(result.changes.map(change => [change.path, change.status]), [
    ['change.txt', 'modified'], ['delete.txt', 'deleted']
  ]);
  assert.equal(Buffer.from(result.changes[0].contentBase64, 'base64').toString('utf8'), 'agent result');
  assert.equal(Buffer.from(baseline.files['delete.txt'].contentBase64, 'base64').toString('utf8'), 'keep until apply');
  assert.equal(await readFile(join(source, 'change.txt'), 'utf8'), 'original');
  assert.equal(await readFile(join(source, 'delete.txt'), 'utf8'), 'keep until apply');
  await assert.rejects(lstat(join(source, 'new.txt')));
  assert.deepEqual(await collectAgentWorkspaceDiff(workspace, baseline), workspaceBefore);
});

test('apply preflights every selected source preimage before writing any path', async t => {
  const { source, workspace, create } = await fixture(t);
  await writeFile(join(source, 'existing.txt'), 'original');
  const { baseline } = await create();
  await writeFile(join(workspace, 'existing.txt'), 'agent result');
  await writeFile(join(workspace, 'new.txt'), 'new result');
  await writeFile(join(source, 'existing.txt'), 'user changed this');

  await assert.rejects(
    preflightAgentWorkspaceChanges(source, workspace, baseline, ['new.txt', 'existing.txt']),
    /изменился после создания снимка/
  );
  await assert.rejects(lstat(join(source, 'new.txt')));
  await assert.rejects(
    applyAgentWorkspaceChanges(source, workspace, baseline, ['new.txt', 'existing.txt']),
    /изменился после создания снимка/
  );
  await assert.rejects(lstat(join(source, 'new.txt')));
  assert.equal(await readFile(join(source, 'existing.txt'), 'utf8'), 'user changed this');
});

test('apply refuses source symlinks and never follows a linked destination', async t => {
  const { source, workspace, create } = await fixture(t);
  await writeFile(join(source, 'file.txt'), 'original');
  const { baseline } = await create();
  await writeFile(join(workspace, 'file.txt'), 'agent result');
  const outside = join(source, 'outside.txt');
  await writeFile(outside, 'outside');
  await rm(join(source, 'file.txt'));
  await symlink(outside, join(source, 'file.txt'));

  await assert.rejects(applyAgentWorkspaceChanges(source, workspace, baseline, ['file.txt']), /символьную ссылку/);
  assert.equal(await readFile(outside, 'utf8'), 'outside');
  assert.equal((await lstat(join(source, 'file.txt'))).isSymbolicLink(), true);
});

test('diff rejects symlinks created in a workspace instead of following them', async t => {
  const { source, workspace, create } = await fixture(t);
  const { baseline } = await create();
  const outside = join(source, 'outside.txt');
  await writeFile(outside, 'must not be read');
  await symlink(outside, join(workspace, 'linked.txt'));
  await assert.rejects(collectAgentWorkspaceDiff(workspace, baseline), /содержит символьную ссылку/);
});

test('diff refuses to display or apply secret-like values introduced by an agent', async t => {
  const { source, workspace, create } = await fixture(t);
  await writeFile(join(source, 'config.json'), '{"mode":"safe"}');
  const { baseline } = await create();
  await writeFile(join(workspace, 'config.json'), '{"api_key":"abcdefghijklmnopqrstuvwx"}');
  await assert.rejects(collectAgentWorkspaceDiff(workspace, baseline), /содержит данные, похожие на секрет/);
});

test('diff excludes a node_modules symlink without following other symlinks', async t => {
  const { source, workspace, create } = await fixture(t);
  const { baseline } = await create();
  const dependencies = join(source, 'external-dependencies');
  await mkdir(dependencies);
  await writeFile(join(dependencies, 'must-not-be-read.txt'), 'outside workspace');
  await symlink(dependencies, join(workspace, 'node_modules'));
  assert.deepEqual(await collectAgentWorkspaceDiff(workspace, baseline), []);

  await symlink(dependencies, join(workspace, 'other-link'));
  await assert.rejects(collectAgentWorkspaceDiff(workspace, baseline), /содержит символьную ссылку/);
});

test('local snapshots use larger 1,000-file, 4 MiB/file, and 64 MiB total limits', async t => {
  const { source, workspace, create } = await fixture(t);
  const maxFileBytes = 4 * 1024 * 1024;
  await writeFile(join(source, 'too-large.txt'), '');
  await truncate(join(source, 'too-large.txt'), maxFileBytes + 1);
  await assert.rejects(create(), /превышает лимит 4 МиБ/);
  await assert.rejects(lstat(workspace));

  await rm(join(source, 'too-large.txt'));
  await writeFile(join(source, 'at-limit.bin'), '');
  await truncate(join(source, 'at-limit.bin'), maxFileBytes);
  const atLimit = await create();
  assert.equal(atLimit.baseline.files['at-limit.bin'].size, maxFileBytes);
  assert.deepEqual(await collectAgentWorkspaceDiff(workspace, atLimit.baseline), []);
  await rm(workspace, { recursive: true, force: true });
  await rm(join(source, 'at-limit.bin'));

  for (let index = 0; index < 17; index++) {
    const path = join(source, `aggregate-${index}.bin`);
    await writeFile(path, '');
    await truncate(path, maxFileBytes);
  }
  await assert.rejects(create(), /превышает лимит 64 МиБ/);
  await assert.rejects(lstat(workspace));

  for (let index = 0; index < 17; index++) await rm(join(source, `aggregate-${index}.bin`));
  for (let index = 0; index < 1000; index++) await writeFile(join(source, `file-${index}.txt`), '');
  const atFileLimit = await create();
  assert.equal(Object.keys(atFileLimit.baseline.files).length, 1000);
  await rm(workspace, { recursive: true, force: true });
  await writeFile(join(source, 'file-1000.txt'), '');
  await assert.rejects(create(), /не более 1000 файлов/);
  await assert.rejects(lstat(workspace));
});

test('local diffs use larger 1,000-file, 4 MiB/file, and 64 MiB total limits', async t => {
  const { workspace, create } = await fixture(t);
  const { baseline } = await create();
  const maxFileBytes = 4 * 1024 * 1024;
  await writeFile(join(workspace, 'too-large.txt'), '');
  await truncate(join(workspace, 'too-large.txt'), maxFileBytes + 1);
  await assert.rejects(collectAgentWorkspaceDiff(workspace, baseline), /превышает лимит 4 МиБ/);
  await rm(join(workspace, 'too-large.txt'));

  await writeFile(join(workspace, 'at-limit.bin'), '');
  await truncate(join(workspace, 'at-limit.bin'), maxFileBytes);
  assert.equal((await collectAgentWorkspaceDiff(workspace, baseline))[0].path, 'at-limit.bin');
  await rm(join(workspace, 'at-limit.bin'));

  for (let index = 0; index < 17; index++) {
    const path = join(workspace, `aggregate-${index}.bin`);
    await writeFile(path, '');
    await truncate(path, maxFileBytes);
  }
  await assert.rejects(collectAgentWorkspaceDiff(workspace, baseline), /превышает лимит 64 МиБ/);
  for (let index = 0; index < 17; index++) await rm(join(workspace, `aggregate-${index}.bin`));

  for (let index = 0; index < 1001; index++) await writeFile(join(workspace, `file-${index}.txt`), '');
  await assert.rejects(collectAgentWorkspaceDiff(workspace, baseline), /не более 1000 файлов/);
});

test('rejects traversal, sensitive paths, duplicate selections, and overlapping roots', async t => {
  const { source, workspace, create } = await fixture(t);
  await writeFile(join(source, 'safe.txt'), 'safe');
  const { baseline } = await create();
  await writeFile(join(workspace, 'safe.txt'), 'changed');

  for (const path of ['../outside.txt', '/tmp/outside.txt', '.env', 'nested/secret.txt', 'a\\b']) {
    await assert.rejects(applyAgentWorkspaceChanges(source, workspace, baseline, [path]));
  }
  await assert.rejects(applyAgentWorkspaceChanges(source, workspace, baseline, ['safe.txt', 'safe.txt']), /повторы/);
  await assert.rejects(createAgentWorkspace(source, join(source, 'nested-run')), /не должны пересекаться/);
  assert.equal(await readFile(join(source, 'safe.txt'), 'utf8'), 'safe');
});

test('remote file snapshots use bounded, filtered workspaces and return root metadata', async t => {
  const runId = `run-remote-${Date.now()}`;
  t.after(() => rm(join(tmpdir(), 'nimbus-agent-workspaces', runId), { recursive: true, force: true }));
  const result = await createAgentWorkspaceFromFiles([
    { path: 'src/app.js', content: 'export const app = true;\n' },
    { path: 'data/state.json', content: '{"access_token":"ya29.exampleOAuthSecretValue123"}' },
    { path: '.env', content: 'TOKEN=private' },
    { path: 'dist/app.js', content: 'generated' },
    { path: '.env.example', content: 'TOKEN=\n' }
  ], runId, 'task-remote');
  assert.equal(result.root, result.workspaceRoot);
  assert.equal(result.fileCount, 2);
  assert.equal(await readFile(join(result.root, 'src', 'app.js'), 'utf8'), 'export const app = true;\n');
  await assert.rejects(lstat(join(result.root, 'data', 'state.json')));
  await assert.rejects(lstat(join(result.root, '.env')));
  await assert.rejects(lstat(join(result.root, 'dist')));
  assert.equal(Object.hasOwn(result.baseline.files, '.env.example'), true);

  const countRunId = `run-count-limit-${Date.now()}`;
  const atCountLimit = await createAgentWorkspaceFromFiles(
    Array.from({ length: 500 }, (_item, index) => ({ path: `f-${index}.txt`, content: '' })),
    countRunId, 'task'
  );
  t.after(() => rm(join(tmpdir(), 'nimbus-agent-workspaces', countRunId), { recursive: true, force: true }));
  assert.equal(atCountLimit.fileCount, 500);

  await assert.rejects(createAgentWorkspaceFromFiles(
    Array.from({ length: 501 }, (_item, index) => ({ path: `f-${index}.txt`, content: '' })),
    `run-large-${Date.now()}`, 'task'
  ), /не более 500 файлов/);
  await assert.rejects(createAgentWorkspaceFromFiles(
    [{ path: 'big.txt', content: 'x'.repeat(180 * 1024 + 1) }],
    `run-big-${Date.now()}`, 'task'
  ), /180 КиБ/);
  const exactRemoteTotalFiles = Array.from({ length: 8 }, (_item, index) => ({
    path: `total-${index}.txt`, content: 'x'.repeat(180 * 1024)
  }));
  exactRemoteTotalFiles.push({ path: 'total-last.txt', content: 'x'.repeat(60 * 1024) });
  const totalRunId = `run-total-limit-${Date.now()}`;
  const atTotalLimit = await createAgentWorkspaceFromFiles(exactRemoteTotalFiles, totalRunId, 'task');
  t.after(() => rm(join(tmpdir(), 'nimbus-agent-workspaces', totalRunId), { recursive: true, force: true }));
  assert.equal(atTotalLimit.bytes, 1_500 * 1024);

  await assert.rejects(createAgentWorkspaceFromFiles(
    [...exactRemoteTotalFiles, { path: 'total-overflow.txt', content: 'x' }],
    `run-total-${Date.now()}`, 'task'
  ), /1.5 МиБ/);
});

test('remote external-files entries use local workspace limits alongside bounded project files', async t => {
  const runId = `run-external-${Date.now()}`;
  const result = await createAgentWorkspaceFromFiles([
    { path: 'src/remote.js', content: 'remote source' }
  ], runId, 'task');
  t.after(() => rm(join(tmpdir(), 'nimbus-agent-workspaces', runId), { recursive: true, force: true }));

  const path = 'external-files/config.txt';
  const target = join(result.root, ...path.split('/'));
  await mkdir(join(result.root, 'external-files'), { recursive: true });
  const before = 'a'.repeat(4 * 1024 * 1024);
  const after = 'b'.repeat(4 * 1024 * 1024);
  const bytes = Buffer.from(before, 'utf8');
  await writeFile(target, bytes);
  result.baseline.files[path] = {
    sha256: createHash('sha256').update(bytes).digest('hex'),
    mode: 0o644,
    size: bytes.length,
    contentBase64: bytes.toString('base64')
  };
  await writeFile(target, after);

  const diff = await collectAgentWorkspaceDiff(result.root, result.baseline);
  assert.deepEqual(diff.map(change => [change.path, change.status]), [[path, 'modified']]);
  const prepared = await prepareAgentWorkspaceChangesFromFiles(
    [{ path, content: before }], result.root, result.baseline, [path]
  );
  assert.deepEqual(prepared.changes.map(change => change.path), [path]);
  assert.equal(Buffer.from(prepared.changes[0].contentBase64, 'base64').toString('utf8'), after);
});

test('remote apply preparation returns selected changes only after re-reading matching originals', async t => {
  const runId = `run-prepare-${Date.now()}`;
  const result = await createAgentWorkspaceFromFiles([
    { path: 'change.txt', content: 'original', mode: 0o755 },
    { path: 'delete.txt', content: 'delete me' }
  ], runId, 'task');
  t.after(() => rm(join(tmpdir(), 'nimbus-agent-workspaces', runId), { recursive: true, force: true }));
  await writeFile(join(result.root, 'change.txt'), 'agent result');
  await chmod(join(result.root, 'change.txt'), 0o700);
  await writeFile(join(result.root, 'added.txt'), 'new on server');
  await rm(join(result.root, 'delete.txt'));

  const prepared = await prepareAgentWorkspaceChangesFromFiles([
    { path: 'change.txt', content: 'original', mode: 0o755 },
    { path: 'added.txt', exists: false },
    { path: 'delete.txt', content: 'delete me' }
  ], result.root, result.baseline, ['change.txt', 'added.txt']);
  assert.deepEqual(prepared.changes.map(change => change.path), ['change.txt', 'added.txt']);
  assert.equal(Buffer.from(prepared.changes[0].contentBase64, 'base64').toString('utf8'), 'agent result');
  assert.equal(prepared.changes[0].mode, 0o700);

  await assert.rejects(prepareAgentWorkspaceChangesFromFiles([
    { path: 'change.txt', content: 'changed on server', mode: 0o755 }
  ], result.root, result.baseline, ['change.txt']), /удалённый файл изменился/);
  await assert.rejects(prepareAgentWorkspaceChangesFromFiles([
    { path: 'change.txt', content: 'original', mode: 0o644 }
  ], result.root, result.baseline, ['change.txt']), /удалённый файл изменился/);
  await assert.rejects(prepareAgentWorkspaceChangesFromFiles([], result.root, result.baseline, ['change.txt']), /повторно прочитать/);
});

