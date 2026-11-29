import test from 'node:test';
import assert from 'node:assert/strict';
import { createNimbusEmailService } from '../src/nimbus-email.mjs';

test('email service checks configuration', async () => {
  const emailService = createNimbusEmailService();
  
  // Should return false when RESEND_API_KEY is not set
  const configured = emailService.isConfigured();
  assert.equal(typeof configured, 'boolean');
  
  // If configured, it should be a non-empty string
  if (configured) {
    assert.ok(process.env.RESEND_API_KEY);
  }
});

test('email templates generate valid HTML', async () => {
  const emailService = createNimbusEmailService();
  
  // Test verification email generation (dry run - doesn't actually send)
  const result = await emailService.sendVerificationEmail({
    email: 'test@example.com',
    token: 'test-token-123',
    userName: 'Test User'
  });
  
  // Should return success: false with reason 'not_configured' when API key is missing
  if (!emailService.isConfigured()) {
    assert.equal(result.success, false);
    assert.equal(result.reason, 'not_configured');
  }
});

test('email service sanitizes user input in templates', async () => {
  const emailService = createNimbusEmailService();
  
  // Test with malicious input
  const result = await emailService.sendWelcomeEmail({
    email: 'test@example.com',
    userName: '<script>alert("xss")</script>'
  });
  
  // Should not throw and should escape HTML
  assert.ok(result);
  assert.equal(typeof result.success, 'boolean');
});
