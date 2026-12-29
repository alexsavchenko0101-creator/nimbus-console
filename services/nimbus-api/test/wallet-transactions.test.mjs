import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createNimbusApi } from '../src/nimbus-api.mjs';
import { createNimbusIdentity } from '../src/nimbus-identity.mjs';

describe('wallet transaction history', () => {
  let server;
  let baseUrl;
  const requested = [];
  const identity = {
    authenticate: async token => token === 'member-token' ? { id: 'member-1', role: 'member', emailVerified: true } : null,
    listWalletTransactions: async (userId, options) => {
      requested.push({ userId, ...options });
      return { transactions: [{ id: '9', amountKopecks: -1234, type: 'model_reserve', model: 'claude-test', reservationId: 'res-1', metadata: {}, createdAt: '2026-12-23T10:00:00.000Z' }], snapshotId: options.snapshotId || '9', nextCursor: null };
    }
  };

  before(async () => {
    server = createNimbusApi({ identity, apinetKey: 'test-key', apinetOrigin: 'https://apinet.test' }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => server?.close());

  it('returns the authenticated user journal and preserves integer kopecks', async () => {
    const response = await fetch(`${baseUrl}/v1/account/transactions?limit=75&snapshotId=900&beforeId=800`, { headers: { Authorization: 'Bearer member-token' } });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const body = await response.json();
    assert.equal(body.transactions[0].amountKopecks, -1234);
    assert.equal(body.transactions[0].model, 'claude-test');
    assert.deepEqual(requested.at(-1), { userId: 'member-1', limit: 75, snapshotId: '900', beforeId: '800' });
    assert.equal(body.snapshotId, '900');
  });

  it('requires authentication and rejects invalid limits', async () => {
    const unauthenticated = await fetch(`${baseUrl}/v1/account/transactions`);
    assert.equal(unauthenticated.status, 401);
    const invalid = await fetch(`${baseUrl}/v1/account/transactions?limit=251`, { headers: { Authorization: 'Bearer member-token' } });
    assert.equal(invalid.status, 400);
    const invalidCursor = await fetch(`${baseUrl}/v1/account/transactions?beforeId=not-an-id`, { headers: { Authorization: 'Bearer member-token' } });
    assert.equal(invalidCursor.status, 400);
  });

  it('maps database kopecks and timestamps without rounding', async () => {
    const queries = [];
    let first = true;
    const repository = createNimbusIdentity({ connect: async () => { throw new Error('not used'); }, query: async (sql, params) => {
      queries.push({ sql, params });
      if (first) { first = false; return { rows: [{ snapshot_id: '99' }] }; }
      return { rows: [{ id: '42', amount_kopecks: '-1234', entry_type: 'model_reserve', model: 'claude-test', reservation_id: 'reserve-1', metadata: { source: 'test' }, created_at: new Date('2026-12-23T10:00:00.000Z') }] };
    } });
    const history = await repository.listWalletTransactions('member-1', { limit: 12, beforeId: '55' });
    assert.equal(history.transactions[0].amountKopecks, -1234);
    assert.equal(history.transactions[0].createdAt, '2026-12-23T10:00:00.000Z');
    assert.equal(history.snapshotId, '99');
    assert.equal(history.nextCursor, null);
    assert.equal(queries[0].params[0], 'member-1');
    assert.equal(queries[1].params[0], 'member-1');
    assert.equal(queries[1].params[1], '99');
    assert.equal(queries[1].params[2], '55');
    assert.equal(queries[1].params[3], 12);
    assert.match(queries[1].sql, /id <= \$2::bigint AND \(\$3::bigint IS NULL OR id < \$3::bigint\)/);
  });
});
