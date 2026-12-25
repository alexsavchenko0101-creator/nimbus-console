import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import PasswordResetScreen from '../src/password-reset-screen.mjs';
import { getPasswordResetToken, isPasswordResetPath, requestPasswordReset, resetPassword } from '../src/password-reset.mjs';

test('password reset link is recognized and token is sent to API', async () => {
  const token = 'reset token & with reserved chars';
  const href = `https://nimbus.dev/reset-password?token=${encodeURIComponent(token)}`;
  assert.equal(isPasswordResetPath('/reset-password/'), true);
  assert.equal(getPasswordResetToken(href), token);
  assert.equal(getPasswordResetToken('https://nimbus.dev/login?token=abc'), null);

  let request;
  await resetPassword(token, 'new secure password 123', {
    apiBase: 'https://api.nimbus.dev/',
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, json: async () => ({ success: true }) };
    }
  });
  assert.equal(request.url, 'https://api.nimbus.dev/v1/auth/reset-password');
  assert.equal(request.options.method, 'POST');
  assert.deepEqual(JSON.parse(request.options.body), { token, newPassword: 'new secure password 123' });
});

test('forgot password request sends email and preserves generic API message', async () => {
  let request;
  const result = await requestPasswordReset(' person@example.com ', {
    apiBase: 'https://api.nimbus.dev',
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, json: async () => ({ success: true, message: 'Если аккаунт существует, письмо отправлено.' }) };
    }
  });
  assert.equal(request.url, 'https://api.nimbus.dev/v1/auth/forgot-password');
  assert.deepEqual(JSON.parse(request.options.body), { email: 'person@example.com' });
  assert.match(result.message, /Если аккаунт существует/);
});

test('password reset rejects short passwords and reports API token errors', async () => {
  await assert.rejects(resetPassword('valid-token', 'short', { apiBase: 'https://api.nimbus.dev' }), /минимум 12/);
  await assert.rejects(resetPassword('expired-token-12345678901234567890', 'long enough password', {
    apiBase: 'https://api.nimbus.dev',
    fetchImpl: async () => ({ ok: false, status: 400, json: async () => ({ error: 'Токен восстановления недействителен или истёк.' }) })
  }), /недействителен или истёк/);
});

test('reset route renders request and token entry states', () => {
  const requestMarkup = renderToStaticMarkup(React.createElement(PasswordResetScreen, { locationHref: 'https://nimbus.dev/reset-password' }));
  assert.match(requestMarkup, /Восстановление пароля/);
  assert.match(requestMarkup, /Отправить ссылку/);

  const resetMarkup = renderToStaticMarkup(React.createElement(PasswordResetScreen, { locationHref: 'https://nimbus.dev/reset-password?token=test-token' }));
  assert.match(resetMarkup, /Создать новый пароль/);
  assert.match(resetMarkup, /Повторите пароль/);
});
