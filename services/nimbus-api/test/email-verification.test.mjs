import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createNimbusIdentity } from '../src/nimbus-identity.mjs';

test('email verification flow', async t => {
  const rows = new Map();
  const pool = {
    async query(sql, params = []) {
      if (sql.includes('INSERT INTO nimbus_email_verification_tokens')) {
        const id = randomUUID();
        rows.set(id, { id, user_id: params[0], token_hash: params[1], expires_at: params[2], used_at: null, created_at: new Date() });
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('SELECT vt.*, u.email FROM nimbus_email_verification_tokens')) {
        const token = [...rows.values()].find(r => r.token_hash === params[0] && !r.used_at && r.expires_at > new Date());
        return { rows: token ? [{ ...token, email: 'test@example.com' }] : [], rowCount: token ? 1 : 0 };
      }
      if (sql.includes('UPDATE nimbus_email_verification_tokens SET used_at')) {
        const token = rows.get(params[0]);
        if (token) token.used_at = new Date();
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('UPDATE nimbus_users SET email_verified')) {
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('SELECT email, email_verified FROM nimbus_users')) {
        return { rows: [{ email: 'test@example.com', email_verified: false }], rowCount: 1 };
      }
      if (sql.includes('SELECT COUNT(*) as count FROM nimbus_email_verification_tokens')) {
        return { rows: [{ count: 0 }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    async connect() {
      return {
        async query(sql, params = []) {
          if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) return { rows: [], rowCount: 0 };
          return pool.query(sql, params);
        },
        release() {}
      };
    }
  };

  const identity = createNimbusIdentity(pool);
  const userId = randomUUID();

  // Create verification token
  const { token, expiresAt } = await identity.createEmailVerificationToken(userId);
  assert.ok(token);
  assert.ok(expiresAt);
  assert.equal(typeof token, 'string');
  assert.ok(token.length > 30);

  // Verify email
  const result = await identity.verifyEmail(token);
  assert.equal(result.success, true);
  assert.equal(result.email, 'test@example.com');

  // Try to verify again (should fail - token already used)
  await assert.rejects(
    async () => identity.verifyEmail(token),
    { status: 400 }
  );
});

test('password reset flow', async t => {
  const rows = new Map();
  const users = new Map();
  const userId = randomUUID();
  users.set('test@example.com', { id: userId, email: 'test@example.com', password_hash: 'old-hash' });

  const pool = {
    async query(sql, params = []) {
      if (sql.includes('SELECT id FROM nimbus_users WHERE email')) {
        const user = users.get(params[0]);
        return { rows: user ? [{ id: user.id }] : [], rowCount: user ? 1 : 0 };
      }
      if (sql.includes('SELECT COUNT(*) as count FROM nimbus_password_reset_tokens')) {
        return { rows: [{ count: 0 }], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO nimbus_password_reset_tokens')) {
        const id = randomUUID();
        rows.set(id, { id, user_id: params[0], token_hash: params[1], expires_at: params[2], used_at: null });
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('SELECT rt.*, u.id as user_id FROM nimbus_password_reset_tokens')) {
        const token = [...rows.values()].find(r => r.token_hash === params[0] && !r.used_at && r.expires_at > new Date());
        return { rows: token ? [{ ...token, user_id: token.user_id }] : [], rowCount: token ? 1 : 0 };
      }
      if (sql.includes('UPDATE nimbus_password_reset_tokens SET used_at')) {
        const token = rows.get(params[0]);
        if (token) token.used_at = new Date();
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('UPDATE nimbus_users SET password_hash')) {
        const user = users.get('test@example.com');
        if (user) user.password_hash = params[1];
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('DELETE FROM nimbus_sessions WHERE user_id')) {
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    },
    async connect() {
      return {
        async query(sql, params = []) {
          if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) return { rows: [], rowCount: 0 };
          return pool.query(sql, params);
        },
        release() {}
      };
    }
  };

  const identity = createNimbusIdentity(pool);

  // Request password reset
  const resetRequest = await identity.createPasswordResetToken('test@example.com');
  assert.equal(resetRequest.success, true);
  assert.equal(resetRequest.emailSent, true);
  assert.ok(resetRequest.token);

  // Reset password
  const result = await identity.resetPassword({
    token: resetRequest.token,
    newPassword: 'NewSecurePassword123!'
  });
  assert.equal(result.success, true);

  // Verify password was updated
  const user = users.get('test@example.com');
  assert.notEqual(user.password_hash, 'old-hash');

  // Try to use token again (should fail)
  await assert.rejects(
    async () => identity.resetPassword({
      token: resetRequest.token,
      newPassword: 'AnotherPassword123!'
    }),
    { status: 400 }
  );
});

test('password reset with non-existent email returns success without sending', async t => {
  const pool = {
    async query(sql, params = []) {
      if (sql.includes('SELECT id FROM nimbus_users WHERE email')) {
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    },
    async connect() {
      return {
        async query(sql, params = []) {
          if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) return { rows: [], rowCount: 0 };
          return pool.query(sql, params);
        },
        release() {}
      };
    }
  };

  const identity = createNimbusIdentity(pool);

  // Request reset for non-existent email (should not reveal if email exists)
  const result = await identity.createPasswordResetToken('nonexistent@example.com');
  assert.equal(result.success, true);
  assert.equal(result.emailSent, false);
});

test('rate limiting for verification emails', async t => {
  const pool = {
    async query(sql, params = []) {
      if (sql.includes('SELECT email, email_verified FROM nimbus_users')) {
        return { rows: [{ email: 'test@example.com', email_verified: false }], rowCount: 1 };
      }
      if (sql.includes('SELECT COUNT(*) as count FROM nimbus_email_verification_tokens')) {
        return { rows: [{ count: 3 }], rowCount: 1 }; // Already sent 3 emails
      }
      return { rows: [], rowCount: 0 };
    },
    async connect() {
      return {
        async query(sql, params = []) {
          if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(sql)) return { rows: [], rowCount: 0 };
          return pool.query(sql, params);
        },
        release() {}
      };
    }
  };

  const identity = createNimbusIdentity(pool);
  const userId = randomUUID();

  // Should be rate limited
  await assert.rejects(
    async () => identity.resendVerificationEmail(userId),
    { status: 429 }
  );
});
