import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('deployment and manual migration instructions include wallet history', async () => {
  const script = await readFile(new URL('../services/nimbus-api/deploy-vps.sh', import.meta.url), 'utf8');
  const readme = await readFile(new URL('../services/nimbus-api/README.md', import.meta.url), 'utf8');
  assert.match(script, /^apply_migration 016_wallet_transaction_history\.sql$/m);
  assert.match(readme, /for migration in [^\n]*016_wallet_transaction_history\.sql; do/);
  const migration = await readFile(new URL('../services/nimbus-api/migrations/016_wallet_transaction_history.sql', import.meta.url), 'utf8');
  assert.match(migration, /metadata/i);
});
