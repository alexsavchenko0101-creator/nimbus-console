import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { createChatSaveScheduler } from '../../../../services/chat-service.mjs';

test('chat saves debounce within each workspace independently', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'nimbus-chat-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const schedule = createChatSaveScheduler();
  const a = join(dir, 'a.json');
  const b = join(dir, 'b.json');
  schedule(dir, a, [{ id: 'old' }], 'a');
  schedule(dir, a, [{ id: 'new' }], 'a');
  schedule(dir, b, [{ id: 'other' }], 'b');
  for (let attempt = 0; attempt < 50; attempt++) {
    await delay(25);
    try {
      assert.deepEqual(JSON.parse(await readFile(a, 'utf8')), [{ id: 'new' }]);
      assert.deepEqual(JSON.parse(await readFile(b, 'utf8')), [{ id: 'other' }]);
      return;
    } catch (error) {
      if (attempt === 49) throw error;
    }
  }
});

test('shutdown flush writes the latest chat before the debounce timer fires', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'nimbus-flush-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const schedule = createChatSaveScheduler();
  const file = join(dir, 'chats.json');
  schedule(dir, file, [{ id: 'first' }]);
  const first = schedule.flush();
  schedule(dir, file, [{ id: 'last' }]);
  await Promise.all([first, schedule.flush()]);
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), [{ id: 'last' }]);
});
