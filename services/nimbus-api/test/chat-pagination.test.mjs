import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createNimbusApi } from '../src/nimbus-api.mjs';

// Only the test client uses real HTTP. The API's model catalog stays in memory.
const fetch = globalThis.fetch;
const userId = '11111111-1111-4111-8111-111111111111';
const chatA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const chatB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const chatC = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const stampA = '2026-12-24 10:00:00.123456+00';
const stampB = '2026-12-24 10:00:00.123455+00';
const stampC = '2026-12-24 10:00:00.123454+00';

async function startChatApi(t, query) {
  const apinetOrigin = 'https://apinet.test';
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url, `${apinetOrigin}/v1/models`);
    return Response.json({ data: [{ id: 'test-model' }] });
  });
  const app = createNimbusApi({
    identity: {
      async authenticate(token) { return token === 'test' ? { id: userId, emailVerified: true } : null; },
      async reserveModelRequest() { assert.fail('Unexpected model request'); }
    },
    pool: {
      query,
      async connect() { assert.fail('Unexpected worker connection'); }
    },
    apinetOrigin,
    apinetKey: 'test-key'
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}/v1/chats`;
}

const headers = { Authorization: 'Bearer test' };

test('chat list uses stable cursor pages and excludes message bodies', async t => {
  const calls = [];
  const rows = [
    { id: chatA, updated_at: new Date('2026-12-24T10:00:00.123Z'), cursor_updated_at: stampA, created_at: new Date(0) },
    { id: chatB, updated_at: new Date('2026-12-24T10:00:00.123Z'), cursor_updated_at: stampB, created_at: new Date(0) },
    { id: chatC, updated_at: new Date('2026-12-24T10:00:00.123Z'), cursor_updated_at: stampC, created_at: new Date(0) }
  ];
  const base = await startChatApi(t, async (sql, params) => {
    calls.push({ sql, params });
    return { rows: calls.length === 1 ? rows : [rows[2]] };
  });

  const firstResponse = await fetch(`${base}?limit=2`, { headers });
  assert.equal(firstResponse.status, 200);
  const first = await firstResponse.json();
  assert.deepEqual(first.chats.map(chat => chat.id), [chatA, chatB]);
  assert.equal(first.hasMore, true);
  assert.equal('messages' in first.chats[0], false);
  assert.equal('apiMessages' in first.chats[0], false);
  assert.equal(calls[0].params.at(-1), 3);
  assert.doesNotMatch(calls[0].sql, /\b(?:api_messages|messages)\b/i);

  const decoded = JSON.parse(Buffer.from(first.nextCursor, 'base64url').toString('utf8'));
  assert.equal(decoded.updatedAt, stampB);
  const secondResponse = await fetch(`${base}?limit=2&cursor=${encodeURIComponent(first.nextCursor)}`, { headers });
  const second = await secondResponse.json();
  assert.deepEqual(second.chats.map(chat => chat.id), [chatC]);
  assert.equal(second.hasMore, false);
  assert.equal(second.nextCursor, null);
  assert.equal(calls[1].params[1], stampB);
  assert.equal(calls[1].params[2], chatB);
});

test('chat list clamps page size and rejects malformed cursors', async t => {
  const calls = [];
  const base = await startChatApi(t, async (_sql, params) => {
    calls.push(params);
    return { rows: [] };
  });

  const response = await fetch(`${base}?limit=500`, { headers });
  assert.equal(response.status, 200);
  assert.equal(calls[0].at(-1), 101);
  assert.deepEqual(await response.json(), { chats: [], hasMore: false, nextCursor: null });
  await fetch(base, { headers });
  assert.deepEqual(calls[1], [userId, 51]);
  const encode = updatedAt => Buffer.from(JSON.stringify({ id: chatA, updatedAt })).toString('base64url');
  for (const cursor of ['', 'not-a-cursor', 'a'.repeat(513), encode('2026-02-30 10:00:00+00'),
    encode('2026-12-24 10:00:00+22'), encode(stampA) + 'x']) {
    const malformed = await fetch(`${base}?cursor=${cursor}`, { headers });
    assert.equal(malformed.status, 400, cursor);
  }
  assert.equal(calls.length, 2);
});

test('project pages break timestamp ties by descending UUID and stop at an exact boundary', async t => {
  const calls = [];
  const rows = [chatC, chatB, chatA].map(id => ({
    id, project_id: 'p', created_at: new Date(0), updated_at: new Date(stampA), cursor_updated_at: stampA
  }));
  const base = await startChatApi(t, async (sql, params) => {
    calls.push({ sql, params });
    return { rows: rows.filter(row => !params[3] || row.id < params[3]).slice(0, params.at(-1)) };
  });
  const first = await (await fetch(`${base}?projectId=p&limit=1`, { headers })).json();
  assert.deepEqual(first.chats.map(chat => chat.id), [chatC]);
  assert.match(calls[0].sql, /WHERE user_id = \$1 AND project_id = \$2 ORDER BY updated_at DESC, id DESC LIMIT \$3/);
  const last = await (await fetch(`${base}?projectId=p&limit=2&cursor=${first.nextCursor}`, { headers })).json();
  assert.match(calls[1].sql, /AND \(updated_at, id\) < \(\$3, \$4\).*LIMIT \$5/);
  assert.deepEqual(calls[1].params, [userId, 'p', stampA, chatC, 3]);
  assert.deepEqual(last.chats.map(chat => chat.id), [chatB, chatA]);
  assert.equal(last.nextCursor, null);
  assert.equal(last.hasMore, false);
});

test('chat detail is authenticated, scoped to the owner and validates IDs', async t => {
  const calls = [];
  const row = { id: chatA, messages: [{ content: 'hello' }], api_messages: [{ role: 'user' }] };
  const base = await startChatApi(t, async (sql, params) => {
    calls.push({ sql, params });
    return { rows: params[1] === chatA ? [row] : [] };
  });
  assert.equal((await fetch(base)).status, 401);
  assert.equal((await fetch(`${base}/${chatA}`)).status, 401);
  const invalid = '-'.repeat(36);
  assert.equal((await fetch(`${base}/${invalid}`, { headers })).status, 400);
  const cursor = Buffer.from(JSON.stringify({ id: invalid, updatedAt: stampA })).toString('base64url');
  assert.equal((await fetch(`${base}?cursor=${cursor}`, { headers })).status, 400);
  assert.equal(calls.length, 0);
  const detail = await (await fetch(`${base}/${chatA}`, { headers })).json();
  assert.deepEqual(detail.messages, row.messages);
  assert.deepEqual(detail.apiMessages, row.api_messages);
  assert.match(calls[0].sql, /WHERE user_id = \$1 AND id = \$2/);
  assert.deepEqual(calls[0].params, [userId, chatA]);
  assert.equal((await fetch(`${base}/${chatB}`, { headers })).status, 404);
});
