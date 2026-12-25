import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import EmailVerificationScreen from '../src/email-verification-screen.mjs';
import { getEmailVerificationToken, isEmailVerificationPath, verifyEmailToken, verifyEmailTokenOnce } from '../src/email-verification.mjs';

test('verification link is recognized and sends its token to Nimbus API', async () => {
  const token = 'token with & reserved chars';
  const href = `https://nimbus.dev/verify-email?token=${encodeURIComponent(token)}`;
  assert.equal(getEmailVerificationToken(href), token);

  let request;
  const result = await verifyEmailToken(getEmailVerificationToken(href), {
    apiBase: 'https://api.nimbus.dev/',
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, json: async () => ({ success: true, message: 'Email успешно подтверждён.' }) };
    }
  });

  assert.equal(request.url, 'https://api.nimbus.dev/v1/auth/verify-email');
  assert.equal(request.options.method, 'POST');
  assert.equal(request.options.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(request.options.body), { token });
  assert.equal(result.success, true);
});

test('verification route ignores unrelated links and reports API failures', async () => {
  assert.equal(getEmailVerificationToken('https://nimbus.dev/login?token=abc'), null);
  await assert.rejects(
    verifyEmailToken('expired-token', {
      apiBase: 'https://api.nimbus.dev',
      fetchImpl: async () => ({ ok: false, status: 400, json: async () => ({ error: 'Токен истёк.' }) })
    }),
    /Токен истёк/
  );
});

test('opening /verify-email renders the application confirmation screen', () => {
  const href = 'https://nimbus.dev/verify-email?token=screen-test-token';
  const pathname = new URL(href).pathname;
  assert.equal(isEmailVerificationPath(pathname), true);

  const markup = renderToStaticMarkup(React.createElement(EmailVerificationScreen, { locationHref: href }));
  assert.match(markup, /ПОДТВЕРЖДЕНИЕ EMAIL/);
  assert.match(markup, /Подтверждаем адрес/);
  assert.match(markup, /role="status"/);
});

test('concurrent StrictMode effect runs share one verification request', async () => {
  let fetchCount = 0;
  let releaseRequest;
  const fetchImpl = () => {
    fetchCount += 1;
    return new Promise(resolve => {
      releaseRequest = () => resolve({ ok: true, json: async () => ({ success: true }) });
    });
  };
  const options = { apiBase: 'https://api.nimbus.dev', fetchImpl };

  const firstEffectRequest = verifyEmailTokenOnce('strict-mode-token', options);
  const secondEffectRequest = verifyEmailTokenOnce('strict-mode-token', options);
  assert.equal(fetchCount, 1);
  releaseRequest();
  assert.deepEqual(await Promise.all([firstEffectRequest, secondEffectRequest]), [{ success: true }, { success: true }]);
});
