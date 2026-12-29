import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createErrorReportHandler } from '../middleware/error-reports.mjs';

function mockResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(data) { this.body = data; return this; }
  };
}

test('error report handler accepts technical metadata and drops private fields', () => {
  const entries = [];
  const handler = createErrorReportHandler({ info: (...args) => entries.push(args) });
  const res = mockResponse();
  handler({
    body: {
      code: 'UPSTREAM_TIMEOUT', status: 504, method: 'POST', path: '/api/chats/secret',
      version: '0.10.8', message: 'private prompt', token: 'secret'
    }
  }, res);
  assert.equal(res.statusCode, 202);
  assert.deepEqual(res.body, { accepted: true });
  assert.equal(entries.length, 1);
  assert.deepEqual(entries[0][1], {
    code: 'UPSTREAM_TIMEOUT', status: 504, method: 'POST', path: 'unknown', version: '0.10.8'
  });
  assert.equal(JSON.stringify(entries).includes('private prompt'), false);
  assert.equal(JSON.stringify(entries).includes('secret'), false);
});

test('error report handler replaces invalid fields instead of logging client text', () => {
  const entries = [];
  const handler = createErrorReportHandler({ info: (...args) => entries.push(args) });
  const res = mockResponse();
  handler({ body: { code: 'token=secret', status: 999, method: 'TRACE', path: '/private', version: 'dev' } }, res);
  assert.equal(res.statusCode, 202);
  assert.deepEqual(entries[0][1], {
    code: 'UNKNOWN', status: null, method: 'UNKNOWN', path: 'unknown', version: 'unknown'
  });
});
