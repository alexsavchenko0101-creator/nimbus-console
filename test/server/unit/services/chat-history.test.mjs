import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createChatHistory } from '../../../../services/chat-history.mjs';
import { migrateLocalChatsToCloud } from '../../../../services/chat-service.mjs';

const cloud = { base: 'https://test.invalid', token: 'test', scope: 'test' };

test('guest pagination filters before slicing, handles ties and never edits or exposes the backup', async () => {
  const chats = ['b', 'c', 'a', 'd', 'other'].map(id => ({
    id, projectId: id === 'other' ? 'other' : 'p', updatedAt: id === 'd' ? 1 : 2,
    messages: ['full'], apiMessages: ['context'], contextSummary: 'private'
  }));
  const history = createChatHistory({ context: () => ({ scope: 'guest' }), readChats: async () => chats });
  const first = await history.page({ projectId: 'p', limit: '2' });
  assert.deepEqual(first.chats.map(chat => chat.id), ['c', 'b']);
  assert.ok(first.hasMore);
  for (const key of ['messages', 'apiMessages', 'contextSummary']) assert.ok(!(key in first.chats[0]));
  const last = await history.page({ projectId: 'p', limit: '2', cursor: first.nextCursor });
  assert.deepEqual(last.chats.map(chat => chat.id), ['a', 'd']);
  assert.equal(last.hasMore, false);
  assert.equal(last.nextCursor, null);
  assert.deepEqual(await history.page({ projectId: 'missing' }), { chats: [], hasMore: false, nextCursor: null });
  await assert.rejects(history.page({ cursor: 'bad' }), { status: 400 });
  await assert.rejects(history.page({ cursor: first.nextCursor + 'x' }), { status: 400 });
  assert.equal(await history.detail('b'), chats[0]);
  assert.deepEqual(chats[0].messages, ['full']);
});

test('cloud list forwards opaque timestamps without reading backups, shared detail recovers streaming history', async () => {
  const cursor = Buffer.from(JSON.stringify({ updatedAt: '2026-12-24 10:00:00.123456+00', id: 'b' })).toString('base64url');
  const backup = { id: 'a', messages: [{ id: 'reply', role: 'assistant', content: 'answer', status: 'complete' }], apiMessages: ['context'] };
  const chats = [backup, { id: 'older', messages: ['keep'] }];
  let reads = 0;
  const calls = [];
  const history = createChatHistory({
    context: () => cloud, readChats: async () => { reads++; return chats; },
    sessions: new Map(), pendingWrites: new Map(),
    fetchImpl: async (url, options) => {
      calls.push(new URL(url));
      assert.equal(options.headers.Authorization, 'Bearer test');
      if (url.includes('?')) return Response.json({ chats: [{ id: 'a' }], hasMore: false, nextCursor: null });
      return Response.json({ id: 'a', messages: [{ id: 'reply', role: 'assistant', content: 'ans', status: 'streaming' }], apiMessages: [] });
    }
  });
  const page = await history.page({ limit: '2', projectId: 'p', cursor });
  assert.deepEqual(page.chats, [{ id: 'a' }]);
  assert.deepEqual(Object.fromEntries(calls[0].searchParams), { limit: '2', projectId: 'p', cursor });
  assert.equal(reads, 0);
  const [detail, concurrent] = await Promise.all([history.detail('a'), history.detail('a')]);
  assert.equal(concurrent, detail);
  assert.equal(await history.detail('a'), detail);
  assert.deepEqual(detail.messages, backup.messages);
  assert.deepEqual(detail.apiMessages, backup.apiMessages);
  assert.equal(calls.length, 2);
  assert.equal(calls[1].pathname, '/v1/chats/a');
  assert.equal(chats[0], detail);
  assert.deepEqual(chats[1].messages, ['keep']);
});

test('cached detail expires after 30 seconds and is cleared by a session reset or access denial', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const chats = [];
  let reads = 0;
  let denied = false;
  const history = createChatHistory({
    context: () => cloud, readChats: async () => chats, sessions: new Map(), pendingWrites: new Map(),
    fetchImpl: async () => {
      if (denied) return Response.json({}, { status: 403 });
      return Response.json({ id: 'a', messages: [++reads], apiMessages: [] });
    }
  });
  const first = await history.detail('a');
  now += 29_999;
  assert.equal(await history.detail('a'), first);
  now++;
  assert.deepEqual((await history.detail('a')).messages, [2]);
  history.reset();
  assert.deepEqual((await history.detail('a')).messages, [3]);
  denied = true;
  await assert.rejects(history.page({}), { status: 403 });
  await assert.rejects(history.detail('a', { allowBackup: true }), { status: 403 });
});

test('a late network failure cannot re-enable backup access after a denial', async () => {
  let release;
  const slowRequest = new Promise(resolve => { release = resolve; });
  const history = createChatHistory({
    context: () => cloud, readChats: async () => [{ id: 'a', messages: [] }],
    sessions: new Map(), pendingWrites: new Map(),
    fetchImpl: async url => url.includes('projectId=slow') ? slowRequest : Response.json({}, { status: 403 })
  });
  const pending = history.page({ projectId: 'slow' });
  await assert.rejects(history.page({}), { status: 403 });
  release(Response.json({}, { status: 503 }));
  await assert.rejects(pending, { status: 401 });
  await assert.rejects(history.detail('a', { allowBackup: true }), { status: 403 });
});

test('cloud detail keeps live turns and ignores a response after switching accounts', async () => {
  const chats = [];
  const chat = { id: 'a', messages: ['live'] };
  const sessions = new Map([['a', { scope: cloud.scope, busy: true, chat }]]);
  const pendingWrites = new Map();
  let source = cloud;
  const history = createChatHistory({
    context: () => source, readChats: async () => chats, sessions, pendingWrites,
    fetchImpl: async () => {
      source = { ...cloud, scope: 'different' };
      return Response.json({ id: 'a', messages: ['stale'], apiMessages: [] });
    }
  });
  assert.equal(await history.detail('a'), chat);
  sessions.clear();
  pendingWrites.set('a', { scope: cloud.scope, chat });
  assert.equal(await history.detail('a'), chat);
  pendingWrites.clear();
  await assert.rejects(history.detail('a'), { status: 401 });
  assert.deepEqual(chats, []);
});

test('migration checks subsequent metadata pages before creating any chats', async t => {
  const root = await mkdtemp(join(tmpdir(), 'chat-migration-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = join(root, 'chats.json');
  await writeFile(file, JSON.stringify([{ id: 'older', messages: [] }]));
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push([new URL(url).searchParams.get('cursor'), options.method || 'GET']);
    return Response.json(calls.length === 1
      ? { chats: [{ id: 'newer' }], hasMore: true, nextCursor: 'next' }
      : { chats: [{ id: 'older' }], hasMore: false, nextCursor: null });
  });
  assert.deepEqual(await migrateLocalChatsToCloud(file, cloud.base, cloud.token), { migrated: 0, skipped: 1 });
  assert.deepEqual(calls, [[null, 'GET'], ['next', 'GET']]);
});

test('only an unavailable cloud permits browsing backup pages, never a denial or a partial cloud page', async () => {
  const chats = [{ id: 'a', messages: ['saved'], updatedAt: 2 }, { id: 'b', messages: [], updatedAt: 1 }];
  let status = 503;
  const history = createChatHistory({
    context: () => cloud, readChats: async () => chats, sessions: new Map(), pendingWrites: new Map(),
    fetchImpl: async () => Response.json({}, { status })
  });
  await assert.rejects(history.page({ cursor: 'cloud' }), { status: 503 });
  const first = await history.page({ limit: 1 });
  assert.deepEqual(first.chats.map(chat => chat.id), ['a']);
  const last = await history.page({ limit: 1, cursor: first.nextCursor });
  assert.deepEqual(last.chats.map(chat => chat.id), ['b']);
  assert.equal(last.nextCursor, null);
  assert.equal(await history.detail('a', { allowBackup: true }), chats[0]);
  await assert.rejects(history.detail('a'), { status: 503 });
  status = 403;
  await assert.rejects(history.page({}), { status });
  await assert.rejects(history.detail('a', { allowBackup: true }), { status });
});

test('deleting a previously unopened chat while its detail loads prevents stale cache insertion', async () => {
  const chats = [];
  const history = createChatHistory({
    context: () => cloud, readChats: async () => chats, sessions: new Map(), pendingWrites: new Map(),
    fetchImpl: async () => {
      history.invalidate('a');
      return Response.json({ id: 'a', messages: [], apiMessages: [] });
    }
  });
  assert.equal(await history.detail('a'), undefined);
  assert.deepEqual(chats, []);
});
