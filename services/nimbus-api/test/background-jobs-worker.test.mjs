import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createNimbusBackgroundJobs } from '../src/nimbus-background-jobs.mjs';

test('VPS worker runs an isolated snapshot, records usage, and returns a reviewable diff', async t => {
  const nativeFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (input, init = {}) => {
    if (String(input) !== 'https://apinet.test/v1/messages') return nativeFetch(input, init);
    requests.push(JSON.parse(init.body));
    const content = requests.length === 1
      ? [{ type: 'tool_use', id: 'write-1', name: 'write_file', input: { path: 'src/agent.js', content: 'export const nimbus = true;\n' } }]
      : [{ type: 'text', text: 'Added an isolated result file.' }];
    return new Response(JSON.stringify({ content, stop_reason: requests.length === 1 ? 'tool_use' : 'end_turn', usage: { input_tokens: 100, output_tokens: 20 } }), { headers: { 'Content-Type': 'application/json' } });
  };
  t.after(() => { globalThis.fetch = nativeFetch; });

  const rows = new Map();
  const applyUpdate = (sql, params) => {
    const row = rows.get(params[0]);
    if (!row) return null;
    for (const match of sql.matchAll(/([a-z_]+) = \$(\d+)/g)) {
      const [, column, placeholder] = match;
      if (column === 'id') continue;
      const value = params[Number(placeholder) - 1];
      row[column] = ['original_files', 'workspace_files', 'conversation'].includes(column) && typeof value === 'string' ? JSON.parse(value) : value;
    }
    if (sql.includes("status = 'running'")) {
      row.status = 'running'; row.worker_id = params[1]; row.started_at = new Date(); row.progress = 'Подготовка рабочего снимка на VPS';
    }
    return row;
  };
  const pool = {
    async query(sql, params = []) {
      if (sql.includes('count(*) FILTER')) return { rows: [{ active: [...rows.values()].filter(row => ['pending', 'running'].includes(row.status)).length, recent: rows.size }] };
      if (sql.includes('INSERT INTO nimbus_background_jobs')) {
        const row = { id: randomUUID(), user_id: params[0], project_id: params[1], project_name: params[2], model: params[3], prompt: params[4], original_files: JSON.parse(params[5]), workspace_files: JSON.parse(params[5]), max_steps: params[6], max_runtime_seconds: params[7], max_spend_kopecks: params[8], status: 'pending', progress: 'В очереди на VPS', steps_completed: 0, spent_kopecks: 0, created_at: new Date(), started_at: null, finished_at: null, summary: '', execution_log: [] };
        rows.set(row.id, row);
        return { rows: [row] };
      }
      if (sql.includes('INSERT INTO nimbus_background_worker_stats')) return { rows: [], rowCount: 1 };
      if (sql.includes('INSERT INTO nimbus_background_job_events')) return { rows: [], rowCount: 1 };
      if (sql.includes('UPDATE nimbus_background_jobs') && sql.includes('execution_log')) return { rows: [], rowCount: 1 };
      if (sql.includes('UPDATE nimbus_background_jobs') && sql.includes('last_heartbeat')) return { rows: [], rowCount: 1 };
      if (sql.startsWith('DELETE FROM nimbus_background_jobs')) return { rows: [], rowCount: 0 };
      if (sql.includes('SELECT cancel_requested')) return { rows: [{ cancel_requested: rows.get(params[0])?.cancel_requested || false }] };
      if (sql.includes('SELECT * FROM nimbus_background_jobs')) { const row = rows.get(params[0]); return { rows: row?.user_id === params[1] ? [row] : [] }; }
      if (sql.includes('UPDATE nimbus_background_jobs SET status = $2')) return { rows: [applyUpdate(sql, params)] };
      if (sql.includes('UPDATE nimbus_background_jobs SET')) { applyUpdate(sql, params); return { rows: [] }; }
      throw new Error(`Unexpected fake pool query: ${sql.slice(0, 100)}`);
    },
    async connect() {
      return {
        async query(sql, params = []) {
          if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) return { rows: [], rowCount: 0 };
          if (sql.includes('SELECT id FROM nimbus_background_jobs')) {
            const row = [...rows.values()].find(item => item.status === 'pending' && !item.cancel_requested);
            return { rows: row ? [{ id: row.id }] : [], rowCount: row ? 1 : 0 };
          }
          if (sql.includes("SET status = 'running'")) return { rows: [applyUpdate(sql, params)], rowCount: 1 };
          throw new Error(`Unexpected transaction query: ${sql.slice(0, 100)}`);
        },
        release() {}
      };
    }
  };
  let reservationCount = 0;
  const identity = {
    reserveModelRequest: async () => { reservationCount++; return { allowed: true, reservedKopecks: 10 }; },
    settleModelRequest: async () => ({ chargedKopecks: 3 }),
    releaseModelRequest: async () => ({}),
    retainReservation: async () => ({})
  };
  const model = { id: 'anthropic/claude-sonnet-test', name: 'Test model', enabled: true, inputKopecksPerMillion: 100, outputKopecksPerMillion: 100 };
  const jobs = createNimbusBackgroundJobs({ pool, identity, apinetKey: 'test-only-secret', apinetOrigin: 'https://apinet.test', listModels: async () => [model] });
  const projectId = randomUUID();
  const queued = await jobs.create({ userId: 'test-user', projectId, projectName: 'Nimbus test', prompt: 'Add a small helper to the project.', model: model.id, files: [{ path: 'README.md', content: '# Nimbus\n' }], maxSteps: 4, maxRuntimeSeconds: 60, maxSpendKopecks: 100 });
  await jobs.start();
  t.after(() => jobs.stop());

  const deadline = Date.now() + 3_000;
  while (rows.get(queued.id)?.status !== 'completed' && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(rows.get(queued.id)?.status, 'completed');
  assert.equal(reservationCount, 2);
  assert.equal(rows.get(queued.id).spent_kopecks, 6);
  assert.equal(requests[0].tools.some(tool => tool.name === 'write_file'), true);
  const result = await jobs.get({ userId: 'test-user', jobId: queued.id, includeResult: true });
  assert.deepEqual(result.changedFiles, [{ path: 'src/agent.js', content: 'export const nimbus = true;\n', created: true }]);
  assert.equal(result.summary, 'Added an isolated result file.');
  await jobs.stop();
});
