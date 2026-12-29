import test from 'node:test';
import assert from 'node:assert/strict';
import { hostedApiOpenApi } from '../config/hosted-api-openapi.mjs';
import { swaggerSpec } from '../config/swagger.mjs';

test('hosted OpenAPI documents bearer auth, rate limits and examples', () => {
  assert.equal(hostedApiOpenApi.components.securitySchemes.NimbusBearer.scheme, 'bearer');
  assert.match(hostedApiOpenApi.info.description, /Authorization:/);
  assert.match(hostedApiOpenApi.info.description, /8 attempts/);
  assert.ok(hostedApiOpenApi.paths['/v1/auth/login'].post);
  assert.ok(hostedApiOpenApi.paths['/v1/chats'].get);
  assert.deepEqual(swaggerSpec.paths['/v1/auth/login'].post.security, []);
  assert.deepEqual(swaggerSpec.paths['/v1/me'].get.security, [{ NimbusBearer: [] }]);
  assert.equal(swaggerSpec.paths['/v1/auth/login'].post.requestBody.content['application/json'].example.email, 'alex@example.com');
});
