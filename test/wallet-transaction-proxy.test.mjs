import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import { createTransactionHistoryProxy } from '../services/wallet-transaction-proxy.mjs';
import { fetchAllTransactions } from '../src/wallet-transactions.mjs';

async function listen(app) {
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { server, url: `http://127.0.0.1:${server.address().port}` };
}

test('HTTP proxy forwards snapshot and cursor across pages', async () => {
  const upstream = express();
  const requests = [];
  upstream.get('/v1/account/transactions', (req, res) => {
    assert.equal(req.get('Authorization'), 'Bearer test-token');
    requests.push({ ...req.query });
    const snapshotId = req.query.snapshotId || '237';
    const beforeId = req.query.beforeId ? Number(req.query.beforeId) : Infinity;
    const records = Array.from({ length: 237 }, (_, i) => 237 - i)
      .filter(id => id <= Number(snapshotId) && id < beforeId)
      .slice(0, Number(req.query.limit)).map(id => ({ id: String(id) }));
    res.json({ transactions: records, snapshotId,
      nextCursor: records.length === Number(req.query.limit) ? records.at(-1).id : null });
  });
  const a = await listen(upstream);
  const local = express();
  local.get('/api/account/transactions', createTransactionHistoryProxy(() => ({ base: a.url, token: 'test-token' })));
  const b = await listen(local);
  try {
    const all = await fetchAllTransactions(async path => {
      const response = await fetch(b.url + path);
      assert.equal(response.status, 200);
      return response.json();
    });
    assert.equal(all.length, 237);
    assert.deepEqual(requests.map(r => r.beforeId), [undefined, '138', '38']);
    assert.deepEqual(requests.map(r => r.snapshotId), [undefined, '237', '237']);
    assert.equal(new Set(all.map(row => row.id)).size, 237);
  } finally { b.server.close(); a.server.close(); }
});
