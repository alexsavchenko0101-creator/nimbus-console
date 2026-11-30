import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createNimbusApi } from '../src/nimbus-api.mjs';

test('authenticated background-job API queues a bounded snapshot, lists it, and cancels it', async t => {
  const nativeFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    if (String(input) === 'https://apinet.test/v1/models') return new Response(JSON.stringify({ data: [{ id: 'anthropic/claude-sonnet-test', display_name: 'Test model' }] }), { headers: { 'Content-Type': 'application/json' } });
    return nativeFetch(input, init);
  };
  t.after(() => { globalThis.fetch = nativeFetch; });

  const rows = new Map();
  const pool = {
    async query(sql, params = []) {
      if (sql.includes('count(*) FILTER')) return { rows: [{ active: [...rows.values()].filter(row => ['pending', 'running'].includes(row.status)).length, recent: rows.size }] };
      if (sql.includes('INSERT INTO nimbus_background_jobs')) {
        const row = { id: randomUUID(), user_id: params[0], project_id: params[1], project_name: params[2], model: params[3], prompt: params[4], original_files: JSON.parse(params[5]), workspace_files: JSON.parse(params[5]), max_steps: params[6], max_runtime_seconds: params[7], max_spend_kopecks: params[8], status: 'pending', progress: 'В очереди на VPS', steps_completed: 0, spent_kopecks: 0, created_at: new Date(), started_at: null, finished_at: null, summary: '' };
        rows.set(row.id, row);
        return { rows: [row] };
      }
      if (sql.includes('SELECT * FROM nimbus_background_jobs') && sql.includes('ORDER BY created_at')) return { rows: [...rows.values()].filter(row => row.user_id === params[0]).slice(0, params[1]) };
      if (sql.includes('SELECT * FROM nimbus_background_jobs')) {
        const row = rows.get(params[0]);
        return { rows: row?.user_id === params[1] ? [row] : [] };
      }
      if (sql.includes("UPDATE nimbus_background_jobs SET cancel_requested = true")) {
        const row = rows.get(params[0]);
        if (!row || row.user_id !== params[1] || !['pending', 'running'].includes(row.status)) return { rows: [] };
        row.status = 'cancelled'; row.progress = 'Задача остановлена до запуска'; row.finished_at = new Date();
        return { rows: [row] };
      }
      throw new Error(`Unexpected fake database query: ${sql.slice(0, 80)}`);
    },
    async connect() { throw new Error('Worker was not started in this route test.'); }
  };
  const identity = {
    authenticate: async token => token === 'test-session-token' ? { id: 'test-user', email: 'test@example.com', emailVerified: true } : null,
    reserveModelRequest: async () => ({ allowed: true })
  };
  const app = createNimbusApi({ identity, pool, apinetKey: 'test-secret', apinetOrigin: 'https://apinet.test', modelRates: { 'anthropic/claude-sonnet-test': { inputKopecksPerMillion: 1, outputKopecksPerMillion: 1 } } });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await new Promise(resolve => server.once('listening', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const headers = { Authorization: 'Bearer test-session-token', 'Content-Type': 'application/json' };
  const id = randomUUID();
  const body = { projectId: id, projectName: 'Nimbus test', prompt: 'Review the entry point and suggest a safe improvement.', model: 'anthropic/claude-sonnet-test', files: [{ path: 'README.md', content: '# Fixture\n' }], maxSteps: 2, maxRuntimeSeconds: 60, maxSpendKopecks: 100 };

  const unauthorized = await nativeFetch(`${origin}/v1/background-jobs`);
  assert.equal(unauthorized.status, 401);
  const invalid = await nativeFetch(`${origin}/v1/background-jobs`, { method: 'POST', headers, body: JSON.stringify({ ...body, files: [{ path: '.env', content: 'ignored' }] }) });
  assert.equal(invalid.status, 400);
  const queued = await nativeFetch(`${origin}/v1/background-jobs`, { method: 'POST', headers, body: JSON.stringify(body) });
  assert.equal(queued.status, 201);
  const { job } = await queued.json();
  assert.equal(job.status, 'pending');
  assert.equal(job.projectId, id);

  const listed = await nativeFetch(`${origin}/v1/background-jobs?limit=20`, { headers });
  assert.equal((await listed.json()).jobs.length, 1);
  const cancelled = await nativeFetch(`${origin}/v1/background-jobs/${job.id}/cancel`, { method: 'POST', headers });
  assert.equal((await cancelled.json()).job.status, 'cancelled');
  const detail = await nativeFetch(`${origin}/v1/background-jobs/${job.id}`, { headers });
  assert.deepEqual((await detail.json()).job.changedFiles, []);
});
