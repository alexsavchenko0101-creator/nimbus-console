import { test } from 'node:test';
import assert from 'node:assert/strict';
import Joi from 'joi';
import { validateBody, validateQuery } from '../middleware/validation.mjs';
import { errorHandler, ValidationError, UnauthorizedError, NotFoundError } from '../middleware/error-handler.mjs';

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

test('error handler includes recovery suggestions in response', () => {
  const response = {
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; }
  };
  const request = { path: '/test', method: 'GET' };
  
  const error = new ValidationError('Invalid input');
  errorHandler(error, request, response);
  
  assert.equal(response.statusCode, 400);
  assert.ok(response.body.error);
  assert.ok(response.body.suggestion);
  assert.equal(response.body.suggestion, 'Проверьте правильность заполнения всех обязательных полей.');
});

test('unauthorized error returns specific recovery suggestion', () => {
  const response = {
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; }
  };
  const request = { path: '/api/secure', method: 'GET' };
  
  const error = new UnauthorizedError('Token expired');
  errorHandler(error, request, response);
  
  assert.equal(response.statusCode, 401);
  assert.equal(response.body.suggestion, 'Войдите в систему заново.');
});

test('not found error returns specific recovery suggestion', () => {
  const response = {
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; }
  };
  const request = { path: '/api/missing', method: 'GET' };
  
  const error = new NotFoundError('Resource not found');
  errorHandler(error, request, response);
  
  assert.equal(response.statusCode, 404);
  assert.equal(response.body.suggestion, 'Запрашиваемый ресурс не найден. Вернитесь на главную страницу.');
});

test('500 error returns generic recovery suggestion', () => {
  const response = {
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; }
  };
  const request = { path: '/api/broken', method: 'POST' };
  
  const error = new Error('Database connection failed');
  errorHandler(error, request, response);
  
  assert.equal(response.statusCode, 500);
  assert.ok(response.body.suggestion);
  assert.match(response.body.suggestion, /поддержку|попробуйте позже/i);
});
