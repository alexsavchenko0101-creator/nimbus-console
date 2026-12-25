import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { chmod, lstat, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const bridgePath = fileURLToPath(new URL('../../../../remote-file-bridge.py', import.meta.url));

function bridgeRequest(root, request) {
  const result = spawnSync('python3', [bridgePath, root], {
    input: `${JSON.stringify({ id: 'test-request', ...request })}\n`,
    encoding: 'utf8',
    timeout: 10_000
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, result.stderr);
  const replies = result.stdout.trim().split(/\r?\n/).map(line => JSON.parse(line));
  return replies.find(reply => reply.id === 'test-request');
}

test('remote bridge preserves reviewed file modes and rejects stale writes and deletes', async t => {
  const root = await mkdtemp(join(tmpdir(), 'nimbus-remote-bridge-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, 'script.sh');
  await writeFile(source, '#!/bin/sh\necho original\n', { mode: 0o750 });
  await chmod(source, 0o750);
  const original = await readFile(source);
  const originalHash = createHash('sha256').update(original).digest('hex');

  const read = bridgeRequest(root, { action: 'read', path: 'script.sh' });
  assert.equal(read.action, 'read');
  assert.equal(read.mode, 0o750);

  const updated = Buffer.from('#!/bin/sh\necho reviewed\n');
  const write = bridgeRequest(root, {
    action: 'write', path: 'script.sh', content: updated.toString('base64'),
    mode: 0o700, expectedExists: true, expectedSha256: originalHash, expectedMode: 0o750
  });
  assert.equal(write.action, 'write');
  assert.equal(await readFile(source, 'utf8'), updated.toString('utf8'));
  assert.equal((await lstat(source)).mode & 0o777, 0o700);

  const staleWrite = bridgeRequest(root, {
    action: 'write', path: 'script.sh', content: original.toString('base64'),
    mode: 0o750, expectedExists: true, expectedSha256: originalHash, expectedMode: 0o750
  });
  assert.equal(staleWrite.action, 'error');
  assert.equal(await readFile(source, 'utf8'), updated.toString('utf8'));

  const staleDelete = bridgeRequest(root, {
    action: 'delete', path: 'script.sh', expectedExists: true,
    expectedSha256: originalHash, expectedMode: 0o750
  });
  assert.equal(staleDelete.action, 'error');
  assert.equal((await lstat(source)).isFile(), true);
});

test('remote bridge requires an absent preimage for reviewed file additions', async t => {
  const root = await mkdtemp(join(tmpdir(), 'nimbus-remote-bridge-add-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const destination = join(root, 'new.txt');
  const request = {
    action: 'write', path: 'new.txt', content: Buffer.from('new').toString('base64'),
    mode: 0o600, expectedExists: false, expectedSha256: null, expectedMode: null
  };
  assert.equal(bridgeRequest(root, request).action, 'write');
  assert.equal((await lstat(destination)).mode & 0o777, 0o600);
  assert.equal(bridgeRequest(root, request).action, 'error');
  assert.equal(await readFile(destination, 'utf8'), 'new');
});
