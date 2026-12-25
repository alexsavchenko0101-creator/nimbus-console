import { describe, it, before, beforeEach, after } from 'node:test';
import assert from 'node:assert';
import { createNimbusApi } from '../src/nimbus-api.mjs';
import { createNimbusIdentity } from '../src/nimbus-identity.mjs';

describe('Session security', () => {
  let app;
  let server;
  let baseUrl;

  // Mock session storage
  let sessions;
  let sessionIdCounter;
  let userIdMap;

  // Helper to generate consistent userId for email
  function getUserId(email) {
    if (!userIdMap.has(email)) {
      userIdMap.set(email, `user-${userIdMap.size + 1}`);
    }
    return userIdMap.get(email);
  }

  // Reset state before each test
  function resetMockState() {
    sessions = new Map();
    sessionIdCounter = 1;
    userIdMap = new Map();
  }

  beforeEach(() => {
    resetMockState();
  });

  // Initialize state
  resetMockState();

  // Mock identity service with session management
  const mockIdentity = {
    authenticate: async (token) => {
      const session = sessions.get(token);
      const idleTimeoutMs = 14 * 86400_000;
      if (!session || session.expiresAt < Date.now() || Date.now() - session.lastActivityAt >= idleTimeoutMs) return null;
      
      // Update last activity
      session.lastActivityAt = Date.now();
      
      return {
        id: session.userId,
        email: session.email,
        role: session.role,
        emailVerified: true,
        sessionId: session.id,
        balance: { amountKopecks: 10000 }
      };
    },

    login: async (email, password, options = {}) => {
      if (password !== 'valid-password') {
        throw Object.assign(new Error('Неверный email или пароль.'), { status: 401 });
      }
      
      const userId = getUserId(email);
      const role = email === 'owner@test.com' ? 'owner' : 'member';
      const accessToken = `token-${Date.now()}-${Math.random()}`;
      const sessionId = sessionIdCounter++;
      const expiresAt = Date.now() + 30 * 86400_000;
      
      sessions.set(accessToken, {
        id: sessionId,
        userId,
        email,
        role,
        accessToken,
        ipAddress: options.ipAddress || null,
        userAgent: options.userAgent || null,
        createdAt: Date.now(),
        lastActivityAt: Date.now(),
        rotatedAt: null,
        expiresAt
      });
      
      return {
        user: { id: userId, email, role, emailVerified: true },
        accessToken,
        expiresAt: new Date(expiresAt).toISOString()
      };
    },

    listSessions: async (userId) => {
      const userSessions = Array.from(sessions.values())
        .filter(s => s.userId === userId && s.expiresAt > Date.now() && Date.now() - s.lastActivityAt < 14 * 86400_000);
      
      return userSessions.map(s => ({
        id: s.id,
        ipAddress: s.ipAddress,
        userAgent: s.userAgent,
        createdAt: new Date(s.createdAt).toISOString(),
        lastActivityAt: s.lastActivityAt ? new Date(s.lastActivityAt).toISOString() : null,
        rotatedAt: s.rotatedAt ? new Date(s.rotatedAt).toISOString() : null,
        expiresAt: new Date(s.expiresAt).toISOString()
      }));
    },

    revokeSession: async (userId, sessionId) => {
      for (const [token, session] of sessions.entries()) {
        if (session.userId === userId && session.id === sessionId) {
          sessions.delete(token);
          return true;
        }
      }
      return false;
    },

    revokeAllSessions: async (userId, exceptSessionId = null) => {
      let count = 0;
      for (const [token, session] of sessions.entries()) {
        if (session.userId === userId && session.id !== exceptSessionId) {
          sessions.delete(token);
          count++;
        }
      }
      return count;
    },

    revoke: async (accessToken) => {
      sessions.delete(accessToken);
    }
  };

  before(async () => {
    app = createNimbusApi({
      identity: mockIdentity,
      apinetKey: 'test-key',
      apinetOrigin: 'http://localhost:9999',
      modelRates: {}
    });

    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', reject);
    });
    const address = server.address();
    baseUrl = `http://localhost:${address.port}`;
  });

  after(() => {
    server?.close();
  });

  it('stores IP address and user agent on login', async () => {
    const response = await fetch(`${baseUrl}/v1/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'TestClient/1.0'
      },
      body: JSON.stringify({
        email: 'user@test.com',
        password: 'valid-password'
      })
    });

    assert.strictEqual(response.status, 200);
    const body = await response.json();
    assert.ok(body.accessToken, 'Should return access token');

    // Verify session has IP and user agent
    const session = Array.from(sessions.values()).find(s => s.accessToken === body.accessToken);
    assert.ok(session, 'Session should exist');
    assert.ok(session.ipAddress, 'Should store IP address');
    assert.strictEqual(session.userAgent, 'TestClient/1.0', 'Should store user agent');
  });

  it('rejects a session after 14 days without activity', async () => {
    const loginResponse = await fetch(`${baseUrl}/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'idle-user@test.com', password: 'valid-password' })
    });
    const { accessToken } = await loginResponse.json();
    const session = sessions.get(accessToken);
    session.lastActivityAt = Date.now() - 14 * 86400_000 - 1;

    const response = await fetch(`${baseUrl}/v1/me`, {
      headers: { 'Authorization': `Bearer ${accessToken}` }
    });
    assert.strictEqual(response.status, 401, 'Idle session should require login again');
  });

  it('rejects an idle database session through production identity authentication without refreshing it', async () => {
    const lastActivityAt = new Date(Date.now() - 14 * 86400_000 - 1);
    let activityRefreshes = 0;
    const pool = {
      connect: async () => ({ release() {} }),
      query: async (sql, values) => {
        if (sql.includes('SELECT u.*, s.id as session_id')) {
          assert.match(sql, /s\.last_activity_at\s*>\s*now\(\)\s*-\s*\(\$2\s*\*\s*INTERVAL '1 day'\)/);
          assert.strictEqual(values[1], 14, 'The production query should use the 14-day idle cutoff');

          const idleCutoff = Date.now() - values[1] * 86400_000;
          const isActive = lastActivityAt.getTime() > idleCutoff;
          return {
            rows: isActive ? [{
              id: 'idle-user',
              email: 'idle-user@test.com',
              role: 'member',
              email_verified: true,
              created_at: new Date().toISOString(),
              session_id: 42
            }] : []
          };
        }

        if (sql.includes('UPDATE nimbus_sessions SET last_activity_at')) activityRefreshes += 1;
        return { rows: [] };
      }
    };
    const identity = createNimbusIdentity(pool);

    const user = await identity.authenticate('valid-test-access-token-123456');

    assert.strictEqual(user, null, 'Production authentication should reject the expired session');
    assert.strictEqual(activityRefreshes, 0, 'Rejected authentication must not refresh last_activity_at');
    assert.strictEqual(lastActivityAt.getTime() < Date.now() - 14 * 86400_000, true, 'Fixture should be older than 14 days');
  });

  it('lists active sessions for authenticated user', async () => {
    // Create a session
    const loginResponse = await fetch(`${baseUrl}/v1/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Browser/1.0'
      },
      body: JSON.stringify({
        email: 'user@test.com',
        password: 'valid-password'
      })
    });

    const { accessToken } = await loginResponse.json();

    // List sessions
    const response = await fetch(`${baseUrl}/v1/auth/sessions`, {
      headers: { 'Authorization': `Bearer ${accessToken}` }
    });

    assert.strictEqual(response.status, 200);
    const body = await response.json();
    assert.ok(Array.isArray(body.sessions), 'Should return sessions array');
    assert.ok(body.sessions.length > 0, 'Should have at least one session');
    
    const currentSession = body.sessions.find(s => s.userAgent === 'Browser/1.0');
    assert.ok(currentSession, 'Should find current session');
    assert.ok(currentSession.ipAddress, 'Session should have IP address');
    assert.ok(currentSession.createdAt, 'Session should have creation timestamp');
    assert.ok(currentSession.lastActivityAt, 'Session should have last activity timestamp');
  });

  it('allows user to revoke specific session', async () => {
    // Create two sessions
    const login1 = await fetch(`${baseUrl}/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'Session1' },
      body: JSON.stringify({ email: 'user@test.com', password: 'valid-password' })
    });
    const { accessToken: token1 } = await login1.json();

    const login2 = await fetch(`${baseUrl}/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'Session2' },
      body: JSON.stringify({ email: 'user@test.com', password: 'valid-password' })
    });
    const { accessToken: token2 } = await login2.json();

    // List sessions to get session IDs
    const listResponse = await fetch(`${baseUrl}/v1/auth/sessions`, {
      headers: { 'Authorization': `Bearer ${token1}` }
    });
    const { sessions: sessionList } = await listResponse.json();
    
    const session2 = sessionList.find(s => s.userAgent === 'Session2');
    assert.ok(session2, 'Should find second session');

    // Revoke session 2 using token 1
    const revokeResponse = await fetch(`${baseUrl}/v1/auth/sessions/${session2.id}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${token1}` }
    });

    assert.strictEqual(revokeResponse.status, 204, 'Should successfully revoke session');

    // Verify token2 no longer works
    const verifyResponse = await fetch(`${baseUrl}/v1/me`, {
      headers: { 'Authorization': `Bearer ${token2}` }
    });
    assert.strictEqual(verifyResponse.status, 401, 'Revoked token should not authenticate');

    // Verify token1 still works
    const verify1Response = await fetch(`${baseUrl}/v1/me`, {
      headers: { 'Authorization': `Bearer ${token1}` }
    });
    assert.strictEqual(verify1Response.status, 200, 'Active token should still work');
  });

  it('prevents revoking sessions of other users', async () => {
    // Create sessions for two different users
    const user1Login = await fetch(`${baseUrl}/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'user1@test.com', password: 'valid-password' })
    });
    const { accessToken: user1Token } = await user1Login.json();

    const user2Login = await fetch(`${baseUrl}/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'user2@test.com', password: 'valid-password' })
    });
    const { accessToken: user2Token } = await user2Login.json();

    // Get user2's session ID
    const user2Sessions = await fetch(`${baseUrl}/v1/auth/sessions`, {
      headers: { 'Authorization': `Bearer ${user2Token}` }
    });
    const { sessions: user2SessionList } = await user2Sessions.json();
    const user2SessionId = user2SessionList[0].id;

    // Try to revoke user2's session using user1's token
    const revokeResponse = await fetch(`${baseUrl}/v1/auth/sessions/${user2SessionId}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${user1Token}` }
    });

    assert.strictEqual(revokeResponse.status, 404, 'Should not find other user\'s session');

    // Verify user2's token still works
    const verifyResponse = await fetch(`${baseUrl}/v1/me`, {
      headers: { 'Authorization': `Bearer ${user2Token}` }
    });
    assert.strictEqual(verifyResponse.status, 200, 'User2 token should still work');
  });

  it('allows revoking all sessions except current', async () => {
    // Create three sessions for the same user
    const logins = await Promise.all([
      fetch(`${baseUrl}/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'Session-A' },
        body: JSON.stringify({ email: 'multiuser@test.com', password: 'valid-password' })
      }),
      fetch(`${baseUrl}/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'Session-B' },
        body: JSON.stringify({ email: 'multiuser@test.com', password: 'valid-password' })
      }),
      fetch(`${baseUrl}/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'Session-C' },
        body: JSON.stringify({ email: 'multiuser@test.com', password: 'valid-password' })
      })
    ]);

    const tokens = await Promise.all(logins.map(r => r.json()));
    const [tokenA, tokenB, tokenC] = tokens.map(t => t.accessToken);

    // Revoke all sessions except the current one (using tokenA)
    const revokeAllResponse = await fetch(`${baseUrl}/v1/auth/sessions`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${tokenA}` }
    });

    assert.strictEqual(revokeAllResponse.status, 200, 'Should successfully revoke all other sessions');
    const { revokedCount } = await revokeAllResponse.json();
    assert.strictEqual(revokedCount, 2, 'Should revoke 2 sessions (B and C)');

    // Verify tokenA still works
    const verifyA = await fetch(`${baseUrl}/v1/me`, {
      headers: { 'Authorization': `Bearer ${tokenA}` }
    });
    assert.strictEqual(verifyA.status, 200, 'Current token should still work');

    // Verify tokenB and tokenC no longer work
    const verifyB = await fetch(`${baseUrl}/v1/me`, {
      headers: { 'Authorization': `Bearer ${tokenB}` }
    });
    assert.strictEqual(verifyB.status, 401, 'Token B should be revoked');

    const verifyC = await fetch(`${baseUrl}/v1/me`, {
      headers: { 'Authorization': `Bearer ${tokenC}` }
    });
    assert.strictEqual(verifyC.status, 401, 'Token C should be revoked');
  });

  it('rejects invalid session ID format', async () => {
    const loginResponse = await fetch(`${baseUrl}/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'user@test.com', password: 'valid-password' })
    });
    const { accessToken } = await loginResponse.json();

    // Try to revoke with invalid session ID
    const response = await fetch(`${baseUrl}/v1/auth/sessions/invalid-id`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${accessToken}` }
    });

    assert.strictEqual(response.status, 400, 'Should reject invalid session ID format');
    const body = await response.json();
    assert.match(body.error, /Некорректный ID сессии/, 'Should return appropriate error message');
  });

  it('returns 404 when revoking non-existent session', async () => {
    const loginResponse = await fetch(`${baseUrl}/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'user@test.com', password: 'valid-password' })
    });
    const { accessToken } = await loginResponse.json();

    // Try to revoke non-existent session
    const response = await fetch(`${baseUrl}/v1/auth/sessions/999999`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${accessToken}` }
    });

    assert.strictEqual(response.status, 404, 'Should return 404 for non-existent session');
  });

  it('requires authentication for session management endpoints', async () => {
    // Try to list sessions without authentication
    const listResponse = await fetch(`${baseUrl}/v1/auth/sessions`);
    assert.strictEqual(listResponse.status, 401, 'Should require authentication for listing sessions');

    // Try to revoke session without authentication
    const revokeResponse = await fetch(`${baseUrl}/v1/auth/sessions/1`, {
      method: 'DELETE'
    });
    assert.strictEqual(revokeResponse.status, 401, 'Should require authentication for revoking sessions');

    // Try to revoke all sessions without authentication
    const revokeAllResponse = await fetch(`${baseUrl}/v1/auth/sessions`, {
      method: 'DELETE'
    });
    assert.strictEqual(revokeAllResponse.status, 401, 'Should require authentication for revoking all sessions');
  });
});
