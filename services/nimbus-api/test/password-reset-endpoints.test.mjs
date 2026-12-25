import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createNimbusApi } from '../src/nimbus-api.mjs';

describe('Password reset browser endpoints', () => {
  const productionOrigin = 'https://195.208.119.207';
  const previousAppUrl = process.env.NIMBUS_APP_URL;
  let server;
  let baseUrl;
  const resetCalls = [];
  const identity = {
    authenticate: async () => null,
    createPasswordResetToken: async email => {
      resetCalls.push({ type: 'request', email });
      return { emailSent: true, token: 'test-reset-token' };
    },
    resetPassword: async input => {
      resetCalls.push({ type: 'reset', ...input });
      return { success: true };
    }
  };

  before(async () => {
    // Verify the no-configuration default used by the production service.
    delete process.env.NIMBUS_APP_URL;
    const app = createNimbusApi({ identity, apinetKey: 'test-key' });
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    if (server) {
      server.close();
      await once(server, 'close');
    }
    if (previousAppUrl === undefined) delete process.env.NIMBUS_APP_URL;
    else process.env.NIMBUS_APP_URL = previousAppUrl;
  });

  const appOrigin = productionOrigin;

  for (const route of ['/v1/auth/forgot-password', '/v1/auth/reset-password']) {
    it(`allows the Nimbus app origin to preflight and POST ${route}`, async () => {
      const preflight = await fetch(`${baseUrl}${route}`, {
        method: 'OPTIONS',
        headers: {
          Origin: appOrigin,
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'content-type'
        }
      });

      assert.equal(preflight.status, 204);
      assert.equal(preflight.headers.get('access-control-allow-origin'), appOrigin);
      assert.equal(preflight.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
      assert.equal(preflight.headers.get('access-control-allow-headers'), 'Content-Type');

      const payload = route.endsWith('forgot-password')
        ? { email: 'member@example.com' }
        : { token: 'test-reset-token', newPassword: 'a-secure-test-password' };
      const response = await fetch(`${baseUrl}${route}`, {
        method: 'POST',
        headers: { Origin: appOrigin, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      assert.equal(response.status, 200);
      assert.equal(response.headers.get('access-control-allow-origin'), appOrigin);
      assert.equal((await response.json()).success, true);
      assert.deepEqual(resetCalls.at(-1), route.endsWith('forgot-password')
        ? { type: 'request', email: 'member@example.com' }
        : { type: 'reset', token: 'test-reset-token', newPassword: 'a-secure-test-password' });
    });
  }

  it('does not grant password reset CORS access to other origins', async () => {
    const untrustedOrigin = new URL(appOrigin);
    untrustedOrigin.port = untrustedOrigin.port === '65534' ? '65533' : '65534';

    for (const route of ['/v1/auth/forgot-password', '/v1/auth/reset-password']) {
      const response = await fetch(`${baseUrl}${route}`, {
        method: 'OPTIONS',
        headers: { Origin: untrustedOrigin.origin, 'Access-Control-Request-Method': 'POST' }
      });
      assert.equal(response.status, 404);
      assert.equal(response.headers.get('access-control-allow-origin'), null);
    }
  });
});
