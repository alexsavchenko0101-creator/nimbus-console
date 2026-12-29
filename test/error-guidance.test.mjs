import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getErrorStatus, getRecoverySuggestion, sanitizeErrorReport } from '../src/error-guidance.mjs';

test('recovery suggestions are selected by stable error code and HTTP status', () => {
  assert.match(getRecoverySuggestion({ code: 'NIMBUS_CONNECTION_OUTCOME_UNKNOWN' }), /баланс/i);
  assert.match(getRecoverySuggestion({ status: 429 }), /подождите/i);
  assert.match(getRecoverySuggestion({ status: 503 }), /временно недоступен/i);
});

test('error status keeps upstream status and falls back to local HTTP status', () => {
  assert.equal(getErrorStatus({ httpStatus: 503 }), 503);
  assert.equal(getErrorStatus({ upstreamStatus: 429, httpStatus: 502 }), 429);
  assert.equal(getErrorStatus({ httpStatus: null }), null);
});

test('error report payload contains only validated technical metadata', () => {
  const report = sanitizeErrorReport({
    code: 'UPSTREAM_TIMEOUT', status: 504, method: 'POST', path: '/api/gateway/test', version: '0.10.8',
    message: 'private prompt', token: 'secret', stack: 'sensitive trace', userId: 'private-id'
  });
  assert.deepEqual(report, {
    code: 'UPSTREAM_TIMEOUT', status: 504, method: 'POST', path: 'unknown', version: '0.10.8'
  });
  assert.deepEqual(sanitizeErrorReport({ code: 'token=secret', status: 999, method: 'TRACE', path: '/api/chats?prompt=private', version: 'dev' }), {
    code: 'UNKNOWN', status: null, method: 'UNKNOWN', path: 'unknown', version: 'unknown'
  });
});

test('dynamic API identifiers are never included in an error report path', () => {
  const report = sanitizeErrorReport({ path: '/api/users/private-user-id/chats/chat-secret' });
  assert.equal(report.path, 'unknown');
  assert.equal(JSON.stringify(report).includes('private-user-id'), false);
  assert.equal(JSON.stringify(report).includes('chat-secret'), false);
});
