import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createErrorReportHandler, createLocalOriginGuard } from '../middleware/error-reports.mjs';
import { sendAnonymizedErrorReport } from '../src/error-guidance.mjs';

test('UI report flow sanitizes before POST and server logs only allowlisted technical fields', async t => {
  const entries = [];
  const logger = { info: (...args) => entries.push(args), warn: (...args) => entries.push(args) };
  const handler = createErrorReportHandler(logger);
  const originGuard = createLocalOriginGuard({
    allowedOrigins: new Set(['http://127.0.0.1:4178']),
    allowedHosts: new Set(['127.0.0.1:4178']),
    logger
  });

  let outgoingBody;
  await sendAnonymizedErrorReport({
    code: 'UPSTREAM_TIMEOUT', status: 504, method: 'WEBSOCKET',
    path: '/api/users/private-user-id/chats/chat-secret',
    message: 'private chat text', chat: 'sensitive transcript', token: 'secret-token', userId: 'private-user-id'
  }, '0.10.8', async (path, report) => {
    assert.equal(path, '/api/error-reports');
    outgoingBody = JSON.stringify(report);
    const req = { body: JSON.parse(outgoingBody), headers: { origin: 'http://127.0.0.1:4178', host: '127.0.0.1:4178' } };
    let responseBody;
    const res = {
      status(code) { this.statusCode = code; return this; },
      json(value) { responseBody = value; return this; }
    };
    let passedOriginGuard = false;
    originGuard(req, res, () => { passedOriginGuard = true; });
    assert.equal(passedOriginGuard, true);
    handler(req, res);
    assert.equal(res.statusCode, 202);
    assert.deepEqual(responseBody, { accepted: true });
  });
  assert.deepEqual(JSON.parse(outgoingBody), {
    code: 'UPSTREAM_TIMEOUT', status: 504, method: 'WEBSOCKET', path: 'unknown', version: '0.10.8'
  });
  assert.equal(entries.length, 1);
  assert.deepEqual(entries[0], ['Anonymized client error report', {
    code: 'UPSTREAM_TIMEOUT', status: 504, method: 'WEBSOCKET', path: 'unknown', version: '0.10.8'
  }]);
  const serializedLog = `${outgoingBody}${JSON.stringify(entries)}`;
  for (const secret of ['private chat text', 'sensitive transcript', 'secret-token', 'private-user-id', 'chat-secret']) {
    assert.equal(serializedLog.includes(secret), false);
  }
});
