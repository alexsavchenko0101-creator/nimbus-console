import { test } from 'node:test';
import assert from 'node:assert/strict';

let fetchCalls = [];
globalThis.fetch = async (url, options) => {
  fetchCalls.push({ url, options });
  return { ok: true, status: 202, json: async () => ({ accepted: true }) };
};

const { reportError, parseApiError } = await import('../public/error-reporter.js');

test('reportError sends only technical fields and drops chat text', async () => {
  fetchCalls = [];
  const result = await reportError({
    code: 'UPSTREAM_TIMEOUT', status: 504, method: 'POST', version: '0.10.8',
    message: 'private prompt', stack: 'secret trace', path: '/api/chats/secret'
  });
  assert.equal(result, true);
  assert.equal(fetchCalls[0].url, '/api/error-reports');
  const body = JSON.parse(fetchCalls[0].options.body);
  assert.deepEqual(body, {
    code: 'UPSTREAM_TIMEOUT', status: 504, method: 'POST', path: 'unknown', version: '0.10.8'
  });
  assert.equal(JSON.stringify(body).includes('private prompt'), false);
  assert.equal(JSON.stringify(body).includes('secret'), false);
});

test('reportError replaces invalid technical fields', async () => {
  fetchCalls = [];
  await reportError({ code: 'token=[REDACTED]', status: 999, method: 'TRACE', version: 'dev' });
  assert.deepEqual(JSON.parse(fetchCalls[0].options.body), {
    code: 'UNKNOWN', status: null, method: 'UNKNOWN', path: 'unknown', version: 'unknown'
  });
});

test('parseApiError extracts message and suggestion from API response', () => {
  const result = parseApiError({
    error: 'Invalid input',
    suggestion: 'Проверьте правильность заполнения всех обязательных полей.'
  });
  
  assert.equal(result.message, 'Invalid input');
  assert.equal(result.suggestion, 'Проверьте правильность заполнения всех обязательных полей.');
});

test('parseApiError handles response with message field', () => {
  const result = parseApiError({
    message: 'Server error',
    suggestion: 'Попробуйте позже.'
  });
  
  assert.equal(result.message, 'Server error');
  assert.equal(result.suggestion, 'Попробуйте позже.');
});

test('parseApiError provides fallback for missing fields', () => {
  const result = parseApiError({ error: 'Some error' });
  
  assert.equal(result.message, 'Some error');
  assert.equal(result.suggestion, 'Попробуйте повторить действие.');
});

test('parseApiError handles null or undefined response', () => {
  const result1 = parseApiError(null);
  assert.match(result1.message, /неизвестная ошибка/i);
  assert.match(result1.suggestion, /попробуйте повторить/i);
  
  const result2 = parseApiError(undefined);
  assert.match(result2.message, /неизвестная ошибка/i);
  assert.match(result2.suggestion, /попробуйте повторить/i);
});

test('parseApiError handles empty response object', () => {
  const result = parseApiError({});
  
  assert.match(result.message, /неизвестная ошибка/i);
  assert.equal(result.suggestion, 'Попробуйте повторить действие.');
});
