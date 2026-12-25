import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual, randomUUID } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const SESSION_DAYS = 30;
const SESSION_IDLE_DAYS = 14;
const MAX_CREDIT_KOPECKS = 100_000_000;

function digest(value) { return createHash('sha256').update(value).digest('hex'); }
function cleanUser(row, balanceKopecks = 0) {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    emailVerified: row.email_verified || false,
    createdAt: new Date(row.created_at).toISOString(),
    balance: { currency: 'RUB', amountKopecks: Number(balanceKopecks) }
  };
}
function creditAmount(value) {
  const amount = Number(value);
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > MAX_CREDIT_KOPECKS) throw new Error('Укажите сумму от 0 до 1 000 000 ₽ в копейках.');
  return amount;
}
function tokenCount(value) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0 || number > 2_000_000) throw new Error('Некорректный объём токенов.');
  return number;
}
function costForTokens(inputTokens, outputTokens, rate, cacheCreationTokens = 0, cacheReadTokens = 0, cacheCreation5mTokens = null, cacheCreation1hTokens = null) {
  const inputRate = Number(rate?.inputKopecksPerMillion);
  const outputRate = Number(rate?.outputKopecksPerMillion);
  const cacheWrite5mRate = Number(rate?.cacheWrite5mKopecksPerMillion || rate?.cacheWriteKopecksPerMillion || 0);
  const cacheWrite1hRate = Number(rate?.cacheWrite1hKopecksPerMillion || rate?.cacheWriteKopecksPerMillion || 0);
  const cacheReadRate = Number(rate?.cacheReadKopecksPerMillion || 0);
  if (!Number.isSafeInteger(inputRate) || inputRate < 1 || !Number.isSafeInteger(outputRate) || outputRate < 1) throw new Error('Для этой модели не задан тариф Nimbus.');

  let cost = Math.ceil(inputTokens * inputRate / 1_000_000) + Math.ceil(outputTokens * outputRate / 1_000_000);
  if (Number.isSafeInteger(cacheCreation5mTokens) || Number.isSafeInteger(cacheCreation1hTokens)) {
    const cache5m = Number.isSafeInteger(cacheCreation5mTokens) ? tokenCount(cacheCreation5mTokens) : 0;
    const cache1h = Number.isSafeInteger(cacheCreation1hTokens) ? tokenCount(cacheCreation1hTokens) : 0;
    if (cacheWrite5mRate > 0 && cache5m > 0) cost += Math.ceil(cache5m * cacheWrite5mRate / 1_000_000);
    if (cacheWrite1hRate > 0 && cache1h > 0) cost += Math.ceil(cache1h * cacheWrite1hRate / 1_000_000);
  } else if (Number(rate?.cacheWriteKopecksPerMillion) > 0 && cacheCreationTokens > 0) {
    cost += Math.ceil(cacheCreationTokens * Number(rate.cacheWriteKopecksPerMillion) / 1_000_000);
  }
  if (cacheReadRate > 0 && cacheReadTokens > 0) cost += Math.ceil(cacheReadTokens * cacheReadRate / 1_000_000);
  return cost;
}

export function normalizeEmail(value) {
  if (typeof value !== 'string') throw new Error('Введите корректный email.');
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Введите корректный email.');
  return email;
}

async function passwordHash(password) {
  if (typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password) > 1024 || /[\0\r\n]/.test(password)) {
    throw new Error('Пароль должен содержать не менее 12 символов.');
  }
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `${salt.toString('hex')}:${Buffer.from(hash).toString('hex')}`;
}

async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || Buffer.byteLength(password) > 1024 || /[\0\r\n]/.test(password)) return false;
  const [saltHex, hashHex] = String(stored || '').split(':');
  if (!/^[a-f0-9]{32}$/.test(saltHex || '') || !/^[a-f0-9]{128}$/.test(hashHex || '')) return false;
  const actual = Buffer.from(await scrypt(password, Buffer.from(saltHex, 'hex'), 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }));
  const expected = Buffer.from(hashHex, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Identity and per-user prepaid-balance repository. Pass a node-postgres Pool. */
export function createNimbusIdentity(pool) {
  if (!pool || typeof pool.connect !== 'function' || typeof pool.query !== 'function') throw new TypeError('A node-postgres Pool is required.');

  async function balanceFor(userId, client = pool) {
    const result = await client.query('SELECT balance_kopecks FROM nimbus_wallets WHERE user_id = $1', [userId]);
    return Number(result.rows[0]?.balance_kopecks || 0);
  }
  async function userForRow(row, client = pool) { return cleanUser(row, await balanceFor(row.id, client)); }
  async function makeSession(userId, ipAddress = null, userAgent = null) {
    const accessToken = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400_000);
    await pool.query(
      'INSERT INTO nimbus_sessions (token_hash, user_id, expires_at, ip_address, user_agent, last_activity_at) VALUES ($1, $2, $3, $4, $5, now())',
      [digest(accessToken), userId, expiresAt, ipAddress, userAgent]
    );
    return { accessToken, expiresAt: expiresAt.toISOString() };
  }

  async function settleReservation({ reservationId, inputTokens, outputTokens, cacheCreationTokens, cacheReadTokens, cacheCreation5mTokens, cacheCreation1hTokens, rate, mode = 'usage' }) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query('SELECT * FROM nimbus_model_reservations WHERE id = $1 FOR UPDATE', [reservationId]);
      if (!result.rowCount) throw new Error('Model request reservation not found.');
      const reservation = result.rows[0];
      const currentBalance = await balanceFor(reservation.user_id, client);
      if (reservation.status !== 'reserved') { await client.query('COMMIT'); return { chargedKopecks: Number(reservation.charged_kopecks || 0), balanceKopecks: currentBalance }; }
      const reserved = Number(reservation.reserved_kopecks);
      let desiredCharge = reserved;
      let actualInput = null;
      let actualOutput = null;
      let actualCacheCreation = null;
      let actualCacheRead = null;
      let actualCacheCreation5m = null;
      let actualCacheCreation1h = null;
      let nextStatus = 'unknown';
      if (mode === 'release') { desiredCharge = 0; nextStatus = 'released'; }
      else if (mode === 'usage' && Number.isSafeInteger(inputTokens) && Number.isSafeInteger(outputTokens)) {
        actualInput = tokenCount(inputTokens); actualOutput = tokenCount(outputTokens);
        actualCacheCreation5m = Number.isSafeInteger(cacheCreation5mTokens) ? tokenCount(cacheCreation5mTokens) : null;
        actualCacheCreation1h = Number.isSafeInteger(cacheCreation1hTokens) ? tokenCount(cacheCreation1hTokens) : null;
        actualCacheCreation = Number.isSafeInteger(cacheCreationTokens)
          ? tokenCount(cacheCreationTokens)
          : actualCacheCreation5m !== null || actualCacheCreation1h !== null
            ? tokenCount((actualCacheCreation5m || 0) + (actualCacheCreation1h || 0))
            : 0;
        actualCacheRead = Number.isSafeInteger(cacheReadTokens) ? tokenCount(cacheReadTokens) : 0;
        desiredCharge = costForTokens(actualInput, actualOutput, rate, actualCacheCreation, actualCacheRead, actualCacheCreation5m, actualCacheCreation1h);
        nextStatus = 'settled';
      }
      const usesApinetBalance = reservation.billing_source === 'apinet';
      // APINET charges the provider account itself. Keep a reservation for concurrent requests,
      // but do not also debit the owner's separate Nimbus wallet.
      const charge = usesApinetBalance ? desiredCharge : Math.min(desiredCharge, reserved + currentBalance);
      const balanceNext = usesApinetBalance ? currentBalance : currentBalance + reserved - charge;
      const refund = reserved - charge;
      const extra = charge - reserved;
      if (!usesApinetBalance) {
        await client.query('UPDATE nimbus_wallets SET balance_kopecks = $2, updated_at = now() WHERE user_id = $1', [reservation.user_id, balanceNext]);
        if (refund > 0) await client.query(
          `INSERT INTO nimbus_wallet_ledger (user_id, amount_kopecks, entry_type, model, reservation_id)
           VALUES ($1, $2, 'model_refund', $3, $4)`, [reservation.user_id, refund, reservation.model, reservationId]
        );
        if (extra > 0) await client.query(
          `INSERT INTO nimbus_wallet_ledger (user_id, amount_kopecks, entry_type, model, reservation_id)
           VALUES ($1, $2, 'model_adjustment', $3, $4)`, [reservation.user_id, -extra, reservation.model, reservationId]
        );
      }
      await client.query(
        `UPDATE nimbus_model_reservations SET status = $2, actual_input_tokens = $3, actual_output_tokens = $4,
         actual_cache_creation_input_tokens = $5, actual_cache_read_input_tokens = $6,
         actual_cache_creation_5m_input_tokens = $7, actual_cache_creation_1h_input_tokens = $8,
         charged_kopecks = $9, settled_at = now() WHERE id = $1`,
        [reservationId, nextStatus, actualInput, actualOutput, actualCacheCreation, actualCacheRead, actualCacheCreation5m, actualCacheCreation1h, charge]
      );
      await client.query('COMMIT');
      return { chargedKopecks: charge, balanceKopecks: balanceNext };
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { /* Preserve the original database error. */ }
      throw error;
    } finally { client.release(); }
  }

  return Object.freeze({
    async bootstrapOwner({ email, password }) {
      const existingOwner = await pool.query("SELECT id FROM nimbus_users WHERE role = 'owner' LIMIT 1");
      if (existingOwner.rowCount) return { created: false };
      const normalized = normalizeEmail(email);
      const hash = await passwordHash(password);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const found = await client.query("SELECT id FROM nimbus_users WHERE role = 'owner' LIMIT 1 FOR UPDATE");
        if (found.rowCount) { await client.query('COMMIT'); return { created: false }; }
        const inserted = await client.query(
          `INSERT INTO nimbus_users (email, password_hash, role) VALUES ($1, $2, 'owner')
           ON CONFLICT (email) DO NOTHING RETURNING id`, [normalized, hash]
        );
        if (!inserted.rowCount) throw new Error('Owner bootstrap email already belongs to a member.');
        await client.query('INSERT INTO nimbus_wallets (user_id) VALUES ($1)', [inserted.rows[0].id]);
        await client.query('COMMIT');
        return { created: true };
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* Preserve the original error. */ }
        throw error;
      } finally { client.release(); }
    },

    async login(email, password, options = {}) {
      const normalized = normalizeEmail(email);
      const result = await pool.query('SELECT * FROM nimbus_users WHERE email = $1 AND disabled_at IS NULL', [normalized]);
      const row = result.rows[0];
      const dummyHash = `${'0'.repeat(32)}:${'0'.repeat(128)}`;
      const valid = await verifyPassword(password, row?.password_hash || dummyHash);
      if (!row || !valid) throw Object.assign(new Error('Неверный email или пароль.'), { status: 401 });
      return { user: await userForRow(row), ...(await makeSession(row.id, options.ipAddress, options.userAgent)) };
    },

    async register({ email, password }, options = {}) {
      const normalized = normalizeEmail(email);
      const hash = await passwordHash(password);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const inserted = await client.query(
          `INSERT INTO nimbus_users (email, password_hash, role) VALUES ($1, $2, 'member') ON CONFLICT (email) DO NOTHING RETURNING *`,
          [normalized, hash]
        );
        if (!inserted.rowCount) { await client.query('ROLLBACK'); throw Object.assign(new Error('Аккаунт с таким email уже существует.'), { status: 409 }); }
        const user = inserted.rows[0];
        const initialBalance = 0; // Новые пользователи начинают с нулевым балансом
        await client.query('INSERT INTO nimbus_wallets (user_id, balance_kopecks) VALUES ($1, $2)', [user.id, initialBalance]);
        await client.query('COMMIT');
        return { user: cleanUser(user, initialBalance), ...(await makeSession(user.id, options.ipAddress, options.userAgent)) };
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* Preserve the original error. */ }
        throw error;
      } finally { client.release(); }
    },

    async authenticate(accessToken) {
      if (typeof accessToken !== 'string' || accessToken.length < 30 || accessToken.length > 200) return null;
      const result = await pool.query(
        `SELECT u.*, s.id as session_id, s.ip_address, s.user_agent, s.created_at as session_created_at
         FROM nimbus_sessions s JOIN nimbus_users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.expires_at > now()
           AND s.last_activity_at > now() - ($2 * INTERVAL '1 day')
           AND u.disabled_at IS NULL`, [digest(accessToken), SESSION_IDLE_DAYS]
      );
      if (!result.rows[0]) return null;
      
      // Update last activity timestamp
      await pool.query('UPDATE nimbus_sessions SET last_activity_at = now() WHERE token_hash = $1', [digest(accessToken)]);
      
      const user = await userForRow(result.rows[0]);
      return { ...user, sessionId: result.rows[0].session_id };
    },

    async revoke(accessToken) {
      if (typeof accessToken === 'string' && accessToken.length < 201) await pool.query('DELETE FROM nimbus_sessions WHERE token_hash = $1', [digest(accessToken)]);
    },

    async rotateSession(accessToken, ipAddress = null, userAgent = null) {
      if (typeof accessToken !== 'string' || accessToken.length < 30 || accessToken.length > 200) return null;
      
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        
        // Find existing session
        const result = await client.query(
          `SELECT u.id as user_id, s.id as session_id
           FROM nimbus_sessions s JOIN nimbus_users u ON u.id = s.user_id
           WHERE s.token_hash = $1 AND s.expires_at > now()
             AND s.last_activity_at > now() - ($2 * INTERVAL '1 day')
             AND u.disabled_at IS NULL
           FOR UPDATE`,
          [digest(accessToken), SESSION_IDLE_DAYS]
        );
        
        if (!result.rows[0]) {
          await client.query('ROLLBACK');
          return null;
        }
        
        const { user_id, session_id } = result.rows[0];
        
        // Create new token
        const newAccessToken = randomBytes(32).toString('base64url');
        const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400_000);
        
        // Update session with new token and rotation timestamp
        await client.query(
          `UPDATE nimbus_sessions 
           SET token_hash = $1, expires_at = $2, rotated_at = now(), 
               ip_address = COALESCE($3, ip_address), user_agent = COALESCE($4, user_agent),
               last_activity_at = now()
           WHERE id = $5`,
          [digest(newAccessToken), expiresAt, ipAddress, userAgent, session_id]
        );
        
        await client.query('COMMIT');
        return { accessToken: newAccessToken, expiresAt: expiresAt.toISOString() };
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* Preserve the original error. */ }
        throw error;
      } finally {
        client.release();
      }
    },

    async listSessions(userId) {
      const result = await pool.query(
        `SELECT id, ip_address, user_agent, created_at, last_activity_at, rotated_at, expires_at
         FROM nimbus_sessions
         WHERE user_id = $1 AND expires_at > now()
           AND last_activity_at > now() - ($2 * INTERVAL '1 day')
         ORDER BY last_activity_at DESC`,
        [userId, SESSION_IDLE_DAYS]
      );
      
      return result.rows.map(row => ({
        id: row.id,
        ipAddress: row.ip_address,
        userAgent: row.user_agent,
        createdAt: new Date(row.created_at).toISOString(),
        lastActivityAt: row.last_activity_at ? new Date(row.last_activity_at).toISOString() : null,
        rotatedAt: row.rotated_at ? new Date(row.rotated_at).toISOString() : null,
        expiresAt: new Date(row.expires_at).toISOString()
      }));
    },

    async revokeSession(userId, sessionId) {
      const result = await pool.query(
        'DELETE FROM nimbus_sessions WHERE id = $1 AND user_id = $2 RETURNING id',
        [sessionId, userId]
      );
      return result.rowCount > 0;
    },

    async revokeAllSessions(userId, exceptSessionId = null) {
      let query = 'DELETE FROM nimbus_sessions WHERE user_id = $1';
      const params = [userId];
      
      if (exceptSessionId) {
        query += ' AND id != $2';
        params.push(exceptSessionId);
      }
      
      const result = await pool.query(query + ' RETURNING id', params);
      return result.rowCount;
    },

    async createInvite({ createdBy, initialBalanceKopecks = 0 }) {
      const amount = creditAmount(initialBalanceKopecks);
      const code = randomBytes(24).toString('base64url');
      const expiresAt = new Date(Date.now() + 7 * 86400_000);
      await pool.query(
        `INSERT INTO nimbus_invites (token_hash, initial_balance_kopecks, created_by, expires_at) VALUES ($1, $2, $3, $4)`,
        [digest(code), amount, createdBy, expiresAt]
      );
      return { code, initialBalanceKopecks: amount, expiresAt: expiresAt.toISOString() };
    },

    async listInvites() {
      const result = await pool.query(
        `SELECT id, initial_balance_kopecks, created_at, expires_at, claimed_at FROM nimbus_invites ORDER BY created_at DESC LIMIT 100`
      );
      return result.rows.map(row => ({ id: row.id, initialBalanceKopecks: Number(row.initial_balance_kopecks), createdAt: new Date(row.created_at).toISOString(), expiresAt: new Date(row.expires_at).toISOString(), claimedAt: row.claimed_at ? new Date(row.claimed_at).toISOString() : null }));
    },

    async revokeInvite(inviteId) {
      const result = await pool.query(
        `DELETE FROM nimbus_invites WHERE id = $1 AND claimed_at IS NULL RETURNING id`,
        [inviteId]
      );
      return result.rowCount > 0;
    },

    async listUsers() {
      const result = await pool.query(
        `SELECT u.id, u.email, u.role, u.created_at, COALESCE(w.balance_kopecks, 0) AS balance_kopecks
         FROM nimbus_users u LEFT JOIN nimbus_wallets w ON w.user_id = u.id ORDER BY u.created_at DESC LIMIT 500`
      );
      return result.rows.map(row => cleanUser(row, row.balance_kopecks));
    },

    async addBalance({ userId, actorUserId, amountKopecks }) {
      const amount = creditAmount(amountKopecks);
      if (amount < 1) throw new Error('Сумма пополнения должна быть больше 0 ₽.');
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const user = await client.query('SELECT * FROM nimbus_users WHERE id = $1 AND disabled_at IS NULL FOR UPDATE', [userId]);
        if (!user.rowCount) { await client.query('ROLLBACK'); return null; }
        const updated = await client.query(
          `UPDATE nimbus_wallets SET balance_kopecks = balance_kopecks + $2, updated_at = now()
           WHERE user_id = $1 RETURNING balance_kopecks`, [userId, amount]
        );
        await client.query(
          `INSERT INTO nimbus_wallet_ledger (user_id, actor_user_id, amount_kopecks, entry_type)
           VALUES ($1, $2, $3, 'admin_credit')`, [userId, actorUserId, amount]
        );
        await client.query('COMMIT');
        return cleanUser(user.rows[0], updated.rows[0].balance_kopecks);
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* Preserve the original error. */ }
        throw error;
      } finally { client.release(); }
    },

    async createPayment({ userId, paymentId, orderId, amountKopecks, qrUrl, qrData, provider = 'cashera_sbp', expiresAt = null }) {
      const expiryTimestamp = expiresAt || new Date(Date.now() + 15 * 60 * 1000); // 15 minutes default
      await pool.query(
        `INSERT INTO nimbus_payments (user_id, payment_id, order_id, amount_kopecks, qr_url, qr_data, status, provider, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $8)`,
        [userId, paymentId, orderId, amountKopecks, qrUrl, qrData, provider, expiryTimestamp]
      );
      return { paymentId, orderId, status: 'pending', amountKopecks, provider, expiresAt: expiryTimestamp.toISOString() };
    },

    async getPayment(paymentId) {
      const result = await pool.query(
        `SELECT id, user_id, payment_id, order_id, amount_kopecks, status, qr_url, qr_data, provider, 
                created_at, completed_at, failed_at, cancelled_at, expires_at, error_message, 
                webhook_received_at, last_status_check_at
         FROM nimbus_payments WHERE payment_id = $1`,
        [paymentId]
      );
      if (!result.rowCount) return null;
      const row = result.rows[0];
      return {
        id: row.id,
        userId: row.user_id,
        paymentId: row.payment_id,
        orderId: row.order_id,
        amountKopecks: Number(row.amount_kopecks),
        status: row.status,
        qrUrl: row.qr_url,
        qrData: row.qr_data,
        provider: row.provider,
        createdAt: new Date(row.created_at).toISOString(),
        completedAt: row.completed_at ? new Date(row.completed_at).toISOString() : null,
        failedAt: row.failed_at ? new Date(row.failed_at).toISOString() : null,
        cancelledAt: row.cancelled_at ? new Date(row.cancelled_at).toISOString() : null,
        expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
        errorMessage: row.error_message,
        webhookReceivedAt: row.webhook_received_at ? new Date(row.webhook_received_at).toISOString() : null,
        lastStatusCheckAt: row.last_status_check_at ? new Date(row.last_status_check_at).toISOString() : null
      };
    },

    async getPaymentByOrderId(orderId) {
      const result = await pool.query(
        `SELECT id, user_id, payment_id, order_id, amount_kopecks, status, qr_url, qr_data, provider, 
                created_at, completed_at, failed_at, cancelled_at, expires_at, error_message, 
                webhook_received_at, last_status_check_at
         FROM nimbus_payments WHERE order_id = $1`,
        [orderId]
      );
      if (!result.rowCount) return null;
      const row = result.rows[0];
      return {
        id: row.id,
        userId: row.user_id,
        paymentId: row.payment_id,
        orderId: row.order_id,
        amountKopecks: Number(row.amount_kopecks),
        status: row.status,
        qrUrl: row.qr_url,
        qrData: row.qr_data,
        provider: row.provider,
        createdAt: new Date(row.created_at).toISOString(),
        completedAt: row.completed_at ? new Date(row.completed_at).toISOString() : null,
        failedAt: row.failed_at ? new Date(row.failed_at).toISOString() : null,
        cancelledAt: row.cancelled_at ? new Date(row.cancelled_at).toISOString() : null,
        expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
        errorMessage: row.error_message,
        webhookReceivedAt: row.webhook_received_at ? new Date(row.webhook_received_at).toISOString() : null,
        lastStatusCheckAt: row.last_status_check_at ? new Date(row.last_status_check_at).toISOString() : null
      };
    },

    async completePayment({ orderId, userId, amountKopecks, webhookReceived = false }) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const updateFields = ['status = $2', 'completed_at = now()'];
        const params = [orderId, 'completed'];
        
        if (webhookReceived) {
          updateFields.push('webhook_received_at = now()');
        }
        
        const payment = await client.query(
          `UPDATE nimbus_payments SET ${updateFields.join(', ')}
           WHERE order_id = $1 AND status = 'pending' RETURNING id, payment_id`,
          params
        );
        
        if (!payment.rowCount) {
          await client.query('ROLLBACK');
          return { alreadyProcessed: true };
        }
        
        await client.query(
          `UPDATE nimbus_wallets SET balance_kopecks = balance_kopecks + $2, updated_at = now()
           WHERE user_id = $1`, [userId, amountKopecks]
        );
        await client.query(
          `INSERT INTO nimbus_wallet_ledger (user_id, entry_type, amount_kopecks, metadata)
           VALUES ($1, 'payment_topup', $2, $3)`,
          [userId, amountKopecks, JSON.stringify({ orderId, paymentId: payment.rows[0].payment_id })]
        );
        await client.query('COMMIT');
        return { success: true, paymentId: payment.rows[0].payment_id };
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },

    async failPayment({ orderId, errorMessage = null, webhookReceived = false }) {
      const updateFields = ['status = $2', 'failed_at = now()'];
      const params = [orderId, 'failed'];
      
      if (errorMessage) {
        updateFields.push(`error_message = $${params.length + 1}`);
        params.push(errorMessage);
      }
      
      if (webhookReceived) {
        updateFields.push('webhook_received_at = now()');
      }
      
      const result = await pool.query(
        `UPDATE nimbus_payments SET ${updateFields.join(', ')}
         WHERE order_id = $1 AND status IN ('pending', 'expired') RETURNING payment_id, user_id`,
        params
      );
      
      if (!result.rowCount) {
        return { alreadyProcessed: true };
      }
      
      return { success: true, paymentId: result.rows[0].payment_id, userId: result.rows[0].user_id };
    },

    async cancelPayment({ orderId, errorMessage = null }) {
      const updateFields = ['status = $2', 'cancelled_at = now()'];
      const params = [orderId, 'cancelled'];
      
      if (errorMessage) {
        updateFields.push(`error_message = $${params.length + 1}`);
        params.push(errorMessage);
      }
      
      const result = await pool.query(
        `UPDATE nimbus_payments SET ${updateFields.join(', ')}
         WHERE order_id = $1 AND status = 'pending' RETURNING payment_id, user_id`,
        params
      );
      
      if (!result.rowCount) {
        return { alreadyProcessed: true };
      }
      
      return { success: true, paymentId: result.rows[0].payment_id, userId: result.rows[0].user_id };
    },

    async expirePayment({ orderId }) {
      const result = await pool.query(
        `UPDATE nimbus_payments SET status = 'expired', failed_at = now()
         WHERE order_id = $1 AND status = 'pending' AND expires_at < now() RETURNING payment_id, user_id`,
        [orderId]
      );
      
      if (!result.rowCount) {
        return { alreadyProcessed: true };
      }
      
      return { success: true, paymentId: result.rows[0].payment_id, userId: result.rows[0].user_id };
    },

    async updatePaymentStatusCheck({ paymentId }) {
      await pool.query(
        `UPDATE nimbus_payments SET last_status_check_at = now() WHERE payment_id = $1`,
        [paymentId]
      );
    },

    async getPendingPayments({ limit = 50, olderThanMinutes = 1 }) {
      const result = await pool.query(
        `SELECT id, payment_id, order_id, user_id, amount_kopecks, provider, created_at, expires_at, last_status_check_at
         FROM nimbus_payments 
         WHERE status = 'pending' 
           AND expires_at > now()
           AND (last_status_check_at IS NULL OR last_status_check_at < now() - interval '1 minute' * $1)
         ORDER BY created_at ASC
         LIMIT $2`,
        [olderThanMinutes, limit]
      );
      return result.rows.map(row => ({
        id: row.id,
        paymentId: row.payment_id,
        orderId: row.order_id,
        userId: row.user_id,
        amountKopecks: Number(row.amount_kopecks),
        provider: row.provider,
        createdAt: new Date(row.created_at).toISOString(),
        expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
        lastStatusCheckAt: row.last_status_check_at ? new Date(row.last_status_check_at).toISOString() : null
      }));
    },

    async getExpiredPayments({ limit = 100 }) {
      const result = await pool.query(
        `SELECT id, payment_id, order_id, user_id
         FROM nimbus_payments 
         WHERE status = 'pending' AND expires_at < now()
         ORDER BY expires_at ASC
         LIMIT $1`,
        [limit]
      );
      return result.rows.map(row => ({
        id: row.id,
        paymentId: row.payment_id,
        orderId: row.order_id,
        userId: row.user_id
      }));
    },

    async listPayments(userId) {
      const result = await pool.query(
        `SELECT id, payment_id, order_id, amount_kopecks, status, qr_url, provider, 
                created_at, completed_at, failed_at, cancelled_at, expires_at, error_message
         FROM nimbus_payments WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
        [userId]
      );
      return result.rows.map(row => ({
        id: row.id,
        paymentId: row.payment_id,
        orderId: row.order_id,
        amountKopecks: Number(row.amount_kopecks),
        status: row.status,
        qrUrl: row.qr_url,
        provider: row.provider,
        createdAt: new Date(row.created_at).toISOString(),
        completedAt: row.completed_at ? new Date(row.completed_at).toISOString() : null,
        failedAt: row.failed_at ? new Date(row.failed_at).toISOString() : null,
        cancelledAt: row.cancelled_at ? new Date(row.cancelled_at).toISOString() : null,
        expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
        errorMessage: row.error_message
      }));
    },

    async listWalletTransactions(userId, { limit = 100, snapshotId = null, beforeId = null } = {}) {
      const safeLimit = Math.min(250, Math.max(1, Number.isInteger(Number(limit)) ? Number(limit) : 100));
      const snapshot = snapshotId === null ? null : String(snapshotId);
      const boundary = beforeId === null ? null : String(beforeId);
      const snapshotResult = snapshot === null
        ? await pool.query('SELECT COALESCE(MAX(id), 0)::text AS snapshot_id FROM nimbus_wallet_ledger WHERE user_id = $1', [userId])
        : null;
      const stableSnapshotId = snapshot ?? String(snapshotResult.rows[0]?.snapshot_id || '0');
      const result = await pool.query(
        `SELECT id, amount_kopecks, entry_type, model, reservation_id, metadata, created_at
         FROM nimbus_wallet_ledger
         WHERE user_id = $1 AND id <= $2::bigint AND ($3::bigint IS NULL OR id < $3::bigint)
         ORDER BY id DESC
         LIMIT $4`,
        [userId, stableSnapshotId, boundary, safeLimit]
      );
      const transactions = result.rows.map(row => ({
        id: String(row.id),
        amountKopecks: Number(row.amount_kopecks),
        type: row.entry_type,
        model: row.model || null,
        reservationId: row.reservation_id || null,
        metadata: row.metadata || {},
        createdAt: new Date(row.created_at).toISOString()
      }));
      return {
        transactions,
        snapshotId: stableSnapshotId,
        nextCursor: transactions.length === safeLimit ? transactions.at(-1).id : null
      };
    },

    async getRole(userId) {
      const result = await pool.query('SELECT role FROM nimbus_users WHERE id = $1 AND disabled_at IS NULL', [userId]);
      return result.rows[0]?.role || null;
    },

    async getApinetReservedKopecks(userId) {
      const result = await pool.query(
        `SELECT COALESCE(SUM(reserved_kopecks), 0) AS amount FROM nimbus_model_reservations
         WHERE user_id = $1 AND billing_source = 'apinet' AND status IN ('reserved','unknown')`, [userId]
      );
      return Number(result.rows[0]?.amount || 0);
    },

    async reserveModelRequest({ reservationId = randomUUID(), userId, model, inputReservedTokens, outputReservedTokens, rate, billingSource = 'nimbus', availableBalanceKopecks }) {
      const inputTokens = tokenCount(inputReservedTokens);
      const outputTokens = tokenCount(outputReservedTokens);
      const reserveInputRate = Math.max(
        Number(rate?.inputKopecksPerMillion) || 0,
        Number(rate?.cacheWrite5mKopecksPerMillion || rate?.cacheWriteKopecksPerMillion) || 0,
        Number(rate?.cacheWrite1hKopecksPerMillion || rate?.cacheWriteKopecksPerMillion) || 0,
        Number(rate?.cacheReadKopecksPerMillion) || 0
      );
      const amount = costForTokens(inputTokens, outputTokens, { ...rate, inputKopecksPerMillion: reserveInputRate });
      if (!['nimbus', 'apinet'].includes(billingSource)) throw new Error('Некорректный источник баланса.');
      if (billingSource === 'apinet' && availableBalanceKopecks !== undefined && (!Number.isSafeInteger(availableBalanceKopecks) || availableBalanceKopecks < 0)) throw new Error('Некорректный остаток APINET.');
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const wallet = await client.query('SELECT balance_kopecks FROM nimbus_wallets WHERE user_id = $1 FOR UPDATE', [userId]);
        let balance = Number(wallet.rows[0]?.balance_kopecks || 0);
        if (billingSource === 'apinet' && Number.isSafeInteger(availableBalanceKopecks) && wallet.rowCount) {
          const pending = await client.query(
            `SELECT COALESCE(SUM(reserved_kopecks), 0) AS amount
             FROM nimbus_model_reservations WHERE user_id = $1 AND billing_source = 'apinet' AND status IN ('reserved','unknown')`, [userId]
          );
          balance = Math.max(0, availableBalanceKopecks - Number(pending.rows[0]?.amount || 0));
        }
        const balanceIsKnown = billingSource === 'nimbus' || Number.isSafeInteger(availableBalanceKopecks);
        if (!wallet.rowCount || (balanceIsKnown && balance < amount)) {
          await client.query('ROLLBACK');
          return { allowed: false, requiredKopecks: amount, balanceKopecks: balance };
        }
        await client.query(
          `INSERT INTO nimbus_model_reservations (id, user_id, model, reserved_kopecks, input_reserved_tokens, output_reserved_tokens, status, billing_source)
           VALUES ($1, $2, $3, $4, $5, $6, 'reserved', $7)`, [reservationId, userId, model, amount, inputTokens, outputTokens, billingSource]
        );
        if (billingSource === 'nimbus') {
          await client.query('UPDATE nimbus_wallets SET balance_kopecks = balance_kopecks - $2, updated_at = now() WHERE user_id = $1', [userId, amount]);
          await client.query(
            `INSERT INTO nimbus_wallet_ledger (user_id, amount_kopecks, entry_type, model, reservation_id)
             VALUES ($1, $2, 'model_reserve', $3, $4)`, [userId, -amount, model, reservationId]
          );
        }
        await client.query('COMMIT');
        return { allowed: true, reservationId, reservedKopecks: amount, balanceKopecks: balanceIsKnown ? balance - amount : null };
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* Preserve the original error. */ }
        throw error;
      } finally { client.release(); }
    },

    async reserveFixedModelRequest({ reservationId = randomUUID(), userId, model, amountKopecks, billingSource = 'nimbus', availableBalanceKopecks }) {
      const amount = Number(amountKopecks);
      if (!Number.isSafeInteger(amount) || amount < 1 || amount > MAX_CREDIT_KOPECKS) throw new Error('Некорректная фиксированная стоимость запроса.');
      if (!['nimbus', 'apinet'].includes(billingSource)) throw new Error('Некорректный источник баланса.');
      if (billingSource === 'apinet' && availableBalanceKopecks !== undefined && (!Number.isSafeInteger(availableBalanceKopecks) || availableBalanceKopecks < 0)) throw new Error('Некорректный остаток APINET.');
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const wallet = await client.query('SELECT balance_kopecks FROM nimbus_wallets WHERE user_id = $1 FOR UPDATE', [userId]);
        let balance = Number(wallet.rows[0]?.balance_kopecks || 0);
        if (billingSource === 'apinet' && Number.isSafeInteger(availableBalanceKopecks) && wallet.rowCount) {
          const pending = await client.query(
            `SELECT COALESCE(SUM(reserved_kopecks), 0) AS amount
             FROM nimbus_model_reservations WHERE user_id = $1 AND billing_source = 'apinet' AND status IN ('reserved','unknown')`, [userId]
          );
          balance = Math.max(0, availableBalanceKopecks - Number(pending.rows[0]?.amount || 0));
        }
        const balanceIsKnown = billingSource === 'nimbus' || Number.isSafeInteger(availableBalanceKopecks);
        if (!wallet.rowCount || (balanceIsKnown && balance < amount)) {
          await client.query('ROLLBACK');
          return { allowed: false, requiredKopecks: amount, balanceKopecks: balance };
        }
        await client.query(
          `INSERT INTO nimbus_model_reservations (id, user_id, model, reserved_kopecks, input_reserved_tokens, output_reserved_tokens, status, billing_source)
           VALUES ($1, $2, $3, $4, 0, 0, 'reserved', $5)`, [reservationId, userId, model, amount, billingSource]
        );
        if (billingSource === 'nimbus') {
          await client.query('UPDATE nimbus_wallets SET balance_kopecks = balance_kopecks - $2, updated_at = now() WHERE user_id = $1', [userId, amount]);
          await client.query(
            `INSERT INTO nimbus_wallet_ledger (user_id, amount_kopecks, entry_type, model, reservation_id)
             VALUES ($1, $2, 'model_reserve', $3, $4)`, [userId, -amount, model, reservationId]
          );
        }
        await client.query('COMMIT');
        return { allowed: true, reservationId, reservedKopecks: amount, balanceKopecks: balanceIsKnown ? balance - amount : null };
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* Preserve the original error. */ }
        throw error;
      } finally { client.release(); }
    },

    async settleFixedModelRequest(reservationId) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await client.query('SELECT * FROM nimbus_model_reservations WHERE id = $1 FOR UPDATE', [reservationId]);
        if (!result.rowCount) throw new Error('Model request reservation not found.');
        const reservation = result.rows[0];
        if (reservation.status === 'reserved') await client.query(
          `UPDATE nimbus_model_reservations SET status = 'settled', charged_kopecks = reserved_kopecks,
           actual_input_tokens = 0, actual_output_tokens = 0, settled_at = now() WHERE id = $1`, [reservationId]
        );
        const balance = await balanceFor(reservation.user_id, client);
        await client.query('COMMIT');
        return { chargedKopecks: Number(reservation.reserved_kopecks), balanceKopecks: balance };
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* Preserve the original error. */ }
        throw error;
      } finally { client.release(); }
    },

    async settleModelRequest({ reservationId, inputTokens, outputTokens, cacheCreationTokens, cacheReadTokens, cacheCreation5mTokens, cacheCreation1hTokens, rate }) {
      return settleReservation({ reservationId, inputTokens, outputTokens, cacheCreationTokens, cacheReadTokens, cacheCreation5mTokens, cacheCreation1hTokens, rate, mode: 'usage' });
    },

    async releaseModelRequest(reservationId) {
      return settleReservation({ reservationId, mode: 'release' });
    },

    async retainReservation(reservationId) {
      return settleReservation({ reservationId, mode: 'unknown' });
    },

    // Email verification
    async createEmailVerificationToken(userId) {
      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours
      
      await pool.query(
        `INSERT INTO nimbus_email_verification_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, $3)`,
        [userId, digest(token), expiresAt]
      );
      
      return { token, expiresAt: expiresAt.toISOString() };
    },

    async verifyEmail(token) {
      if (typeof token !== 'string' || token.length < 30 || token.length > 200) {
        throw Object.assign(new Error('Некорректный токен верификации.'), { status: 400 });
      }

      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        
        const result = await client.query(
          `SELECT vt.*, u.email FROM nimbus_email_verification_tokens vt
           JOIN nimbus_users u ON u.id = vt.user_id
           WHERE vt.token_hash = $1 AND vt.used_at IS NULL AND vt.expires_at > now()
           FOR UPDATE OF vt`,
          [digest(token)]
        );

        if (!result.rowCount) {
          await client.query('ROLLBACK');
          throw Object.assign(new Error('Токен верификации недействителен или истёк.'), { status: 400 });
        }

        const verification = result.rows[0];
        
        await client.query(
          `UPDATE nimbus_email_verification_tokens SET used_at = now() WHERE id = $1`,
          [verification.id]
        );

        await client.query(
          `UPDATE nimbus_users SET email_verified = true WHERE id = $1`,
          [verification.user_id]
        );

        await client.query('COMMIT');
        
        return { success: true, email: verification.email };
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* Preserve original error */ }
        throw error;
      } finally {
        client.release();
      }
    },

    async resendVerificationEmail(userId) {
      const user = await pool.query(
        'SELECT email, email_verified FROM nimbus_users WHERE id = $1 AND disabled_at IS NULL',
        [userId]
      );

      if (!user.rowCount) {
        throw Object.assign(new Error('Пользователь не найден.'), { status: 404 });
      }

      if (user.rows[0].email_verified) {
        throw Object.assign(new Error('Email уже подтверждён.'), { status: 400 });
      }

      // Check rate limit: max 3 verification emails per hour
      const recentTokens = await pool.query(
        `SELECT COUNT(*) as count FROM nimbus_email_verification_tokens
         WHERE user_id = $1 AND created_at > now() - interval '1 hour'`,
        [userId]
      );

      if (Number(recentTokens.rows[0]?.count || 0) >= 3) {
        throw Object.assign(
          new Error('Слишком много попыток. Попробуйте позже.'),
          { status: 429 }
        );
      }

      return this.createEmailVerificationToken(userId);
    },

    // Password reset
    async createPasswordResetToken(email) {
      const normalized = normalizeEmail(email);
      const user = await pool.query(
        'SELECT id FROM nimbus_users WHERE email = $1 AND disabled_at IS NULL',
        [normalized]
      );

      // Always return success to prevent email enumeration
      if (!user.rowCount) {
        return { success: true, emailSent: false };
      }

      const userId = user.rows[0].id;

      // Check rate limit: max 3 reset requests per hour
      const recentTokens = await pool.query(
        `SELECT COUNT(*) as count FROM nimbus_password_reset_tokens
         WHERE user_id = $1 AND created_at > now() - interval '1 hour'`,
        [userId]
      );

      if (Number(recentTokens.rows[0]?.count || 0) >= 3) {
        return { success: true, emailSent: false, rateLimited: true };
      }

      const token = randomBytes(32).toString('base64url');
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

      await pool.query(
        `INSERT INTO nimbus_password_reset_tokens (user_id, token_hash, expires_at)
         VALUES ($1, $2, $3)`,
        [userId, digest(token), expiresAt]
      );

      return { success: true, emailSent: true, token, userId, expiresAt: expiresAt.toISOString() };
    },

    async resetPassword({ token, newPassword }) {
      if (typeof token !== 'string' || token.length < 30 || token.length > 200) {
        throw Object.assign(new Error('Некорректный токен восстановления.'), { status: 400 });
      }

      const hash = await passwordHash(newPassword);
      const client = await pool.connect();

      try {
        await client.query('BEGIN');

        const result = await client.query(
          `SELECT rt.*, u.id as user_id FROM nimbus_password_reset_tokens rt
           JOIN nimbus_users u ON u.id = rt.user_id
           WHERE rt.token_hash = $1 AND rt.used_at IS NULL AND rt.expires_at > now()
           FOR UPDATE OF rt`,
          [digest(token)]
        );

        if (!result.rowCount) {
          await client.query('ROLLBACK');
          throw Object.assign(new Error('Токен восстановления недействителен или истёк.'), { status: 400 });
        }

        const reset = result.rows[0];

        await client.query(
          `UPDATE nimbus_password_reset_tokens SET used_at = now() WHERE id = $1`,
          [reset.id]
        );

        await client.query(
          `UPDATE nimbus_users SET password_hash = $2 WHERE id = $1`,
          [reset.user_id, hash]
        );

        // Invalidate all existing sessions for security
        await client.query(
          `DELETE FROM nimbus_sessions WHERE user_id = $1`,
          [reset.user_id]
        );

        await client.query('COMMIT');

        return { success: true };
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* Preserve original error */ }
        throw error;
      } finally {
        client.release();
      }
    },

    async isEmailVerified(userId) {
      const result = await pool.query(
        'SELECT email_verified FROM nimbus_users WHERE id = $1',
        [userId]
      );
      return result.rows[0]?.email_verified || false;
    }
  });
}
