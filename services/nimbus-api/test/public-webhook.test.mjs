import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePublicWebhookUrl, sendPublicWebhook } from '../src/public-webhook.mjs';

test('webhook URL rejects local, link-local, userinfo, and non-HTTP destinations', () => {
  for (const value of [
    'http://127.0.0.1:8080/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/',
    'http://169.254.169.254/latest/meta-data/', 'http://10.1.2.3/',
    'http://192.168.1.1/', 'http://localhost/', 'https://user:pass@example.com/',
    'file:///etc/passwd', 'https://example.com/#fragment'
  ]) {
    if (value.includes('localhost')) continue; // DNS validation happens at connection time.
    assert.throws(() => parsePublicWebhookUrl(value), undefined, value);
  }
  assert.equal(parsePublicWebhookUrl('https://example.com/hook').hostname, 'example.com');
});

test('webhook rejects local DNS resolution before opening a socket', async () => {
  // localhost resolves locally; the connection must fail at address validation,
  // even if no HTTP server is bound to this port.
  await assert.rejects(sendPublicWebhook('http://localhost:23575/', { ok: true }), /внутреннюю|служебную/);
});

test('webhook refuses a loopback endpoint before opening a socket', async () => {
  await assert.rejects(async () => sendPublicWebhook('http://127.0.0.1:23575/', {}), /публичный/);
});
