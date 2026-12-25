import { test } from 'node:test';
import assert from 'node:assert/strict';
import Joi from 'joi';
import { validateBody, validateQuery } from '../middleware/validation.mjs';
import { errorHandler } from '../middleware/error-handler.mjs';

test('query validation exposes converted values on Express 5 getter-only requests', () => {
  const request = Object.create({ get query() { return { limit: '7' }; } });
  let calls = 0;
  validateQuery(Joi.object({ limit: Joi.number() }))(request, {}, () => { calls++; });
  assert.equal(calls, 1);
  assert.deepEqual(request.query, { limit: 7 });
});

test('missing request body returns validation error before the route handler', () => {
  const response = {
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; }
  };
  validateBody(Joi.object({ name: Joi.string().required() }))({}, response, assert.fail);
  assert.equal(response.statusCode, 400);
  assert.equal(response.body.error, 'Validation failed');
});

test('errors after response headers are sent pass through without another response', () => {
  const error = new Error('incomplete stream');
  let forwarded;
  errorHandler(error, {}, { headersSent: true }, value => { forwarded = value; });
  assert.equal(forwarded, error);
});
