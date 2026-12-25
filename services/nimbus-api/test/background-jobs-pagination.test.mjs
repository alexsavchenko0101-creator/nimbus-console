import test from 'node:test';
import assert from 'node:assert/strict';
import { createNimbusBackgroundJobs } from '../src/nimbus-background-jobs.mjs';

test('background job lists and event histories always request whole rows', async () => {
  const limits = [];
  const jobs = createNimbusBackgroundJobs({
    pool: {
      connect() {},
      async query(_sql, params) {
        limits.push(params.at(-1));
        return { rows: [] };
      }
    },
    identity: { reserveModelRequest() {} },
    listModels: () => []
  });
  await jobs.list({ userId: 'u', limit: '2.5' });
  for (const limit of [-1, 2.5, 100]) {
    await jobs.getJobEvents({ userId: 'u', jobId: 'j', limit });
  }
  assert.deepEqual(limits, [2, 50, 50, 100]);
});
