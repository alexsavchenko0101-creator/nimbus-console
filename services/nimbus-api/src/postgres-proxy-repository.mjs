function quoteFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    product: row.product,
    country: row.country,
    termDays: Number(row.term_days),
    trafficGb: row.traffic_gb == null ? null : Number(row.traffic_gb),
    rotationPeriod: row.rotation_period == null ? null : Number(row.rotation_period),
    providerQuote: row.provider_quote,
    providerCost: row.provider_cost,
    amountMinor: Number(row.amount_minor),
    currency: row.currency.trim(),
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
    expiresAt: new Date(row.expires_at).toISOString()
  };
}

function orderFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    quoteId: row.quote_id,
    product: row.product,
    idempotencyKey: row.idempotency_key,
    providerIdempotencyKey: row.provider_idempotency_key,
    providerListIdempotencyKey: row.provider_list_idempotency_key,
    provider: row.provider,
    providerOrderId: row.provider_order_id == null ? null : Number(row.provider_order_id),
    providerListId: row.provider_list_id == null ? null : Number(row.provider_list_id),
    providerListAttemptedAt: row.provider_list_attempted_at ? new Date(row.provider_list_attempted_at).toISOString() : null,
    country: row.country,
    termDays: Number(row.term_days),
    trafficGb: row.traffic_gb == null ? null : Number(row.traffic_gb),
    rotationPeriod: row.rotation_period == null ? null : Number(row.rotation_period),
    amountMinor: Number(row.amount_minor),
    currency: row.currency.trim(),
    paymentAuthorizationId: row.payment_authorization_id,
    paymentId: row.payment_id,
    providerStatus: row.provider_status,
    credentialsCiphertext: row.credentials_ciphertext,
    status: row.status,
    failureCode: row.failure_code,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    expiresAt: row.expires_at ? new Date(row.expires_at).toISOString() : null,
    activatedAt: row.activated_at ? new Date(row.activated_at).toISOString() : null
  };
}

async function addEvent(client, orderId, eventType, metadata = {}) {
  await client.query(
    `INSERT INTO proxy_order_events (order_id, event_type, safe_metadata)
     VALUES ($1, $2, $3::jsonb)`,
    [orderId, eventType, JSON.stringify(metadata)]
  );
}

/** Postgres implementation for the commerce repository contract. Pass a pg Pool. */
export function createPostgresProxyRepository(pool) {
  if (!pool || typeof pool.connect !== 'function' || typeof pool.query !== 'function') {
    throw new TypeError('A node-postgres Pool is required.');
  }

  async function updateOrderStatus(orderId, status, safeCode) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        `UPDATE proxy_orders
         SET status = $2, failure_code = $3, reconcile_lease_until = NULL, updated_at = now()
         WHERE id = $1
         RETURNING id`,
        [orderId, status, safeCode]
      );
      if (!result.rowCount) throw new Error('Purchase operation not found.');
      await addEvent(client, orderId, status, { code: safeCode });
      await client.query('COMMIT');
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { /* Preserve the original database error. */ }
      throw error;
    } finally { client.release(); }
  }

  return Object.freeze({
    async createQuote(quote) {
      const result = await pool.query(
        `INSERT INTO proxy_quotes
          (id, user_id, product, country, term_days, traffic_gb, rotation_period, provider_quote, provider_cost, amount_minor, currency, status, created_at, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10, $11, 'open', $12, $13)
         RETURNING *`,
        [quote.id, quote.userId, quote.product, quote.country, quote.termDays, quote.trafficGb, quote.rotationPeriod,
          JSON.stringify(quote.providerQuote), quote.providerCost == null ? null : JSON.stringify(quote.providerCost),
          quote.amountMinor, quote.currency, new Date(quote.createdAt), new Date(quote.expiresAt)]
      );
      return quoteFromRow(result.rows[0]);
    },

    async claimPurchase({ userId, quoteId, idempotencyKey, operationId, providerIdempotencyKey, providerListIdempotencyKey, now }) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const existingResult = await client.query(
          `SELECT id, user_id, quote_id, idempotency_key, provider_idempotency_key, provider,
                  provider_order_id, provider_list_id, provider_status, product, country, term_days, traffic_gb, rotation_period, amount_minor, currency,
                  payment_authorization_id, payment_id, status, failure_code,
                  created_at, updated_at, expires_at, activated_at
           FROM proxy_orders WHERE user_id = $1 AND idempotency_key = $2 FOR UPDATE`,
          [userId, idempotencyKey]
        );
        if (existingResult.rowCount) {
          const existing = orderFromRow(existingResult.rows[0]);
          await client.query('COMMIT');
          return existing.quoteId === quoteId
            ? { kind: 'existing', order: existing }
            : { kind: 'conflict', code: 'idempotency_key_reused' };
        }

        const quoteResult = await client.query(
          'SELECT * FROM proxy_quotes WHERE id = $1 AND user_id = $2 FOR UPDATE',
          [quoteId, userId]
        );
        if (!quoteResult.rowCount) {
          await client.query('ROLLBACK');
          return { kind: 'conflict', code: 'quote_not_found' };
        }
        const quote = quoteFromRow(quoteResult.rows[0]);
        if (quote.status !== 'open' || new Date(quote.expiresAt).getTime() <= Number(now)) {
          await client.query('ROLLBACK');
          return { kind: 'conflict', code: quote.status === 'open' ? 'quote_expired' : 'quote_consumed' };
        }

        const inserted = await client.query(
          `INSERT INTO proxy_orders
            (id, user_id, quote_id, idempotency_key, provider_idempotency_key, provider_list_idempotency_key,
             product, country, term_days, traffic_gb, rotation_period, amount_minor, currency, status, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'payment_pending', now(), now())
           ON CONFLICT DO NOTHING
           RETURNING *`,
          [operationId, userId, quoteId, idempotencyKey, providerIdempotencyKey, providerListIdempotencyKey,
            quote.product, quote.country, quote.termDays, quote.trafficGb, quote.rotationPeriod, quote.amountMinor, quote.currency]
        );
        if (!inserted.rowCount) {
          await client.query('ROLLBACK');
          return { kind: 'conflict', code: 'purchase_conflict' };
        }
        await client.query(
          `UPDATE proxy_quotes SET status = 'consumed', consumed_by_order = $2 WHERE id = $1`,
          [quoteId, operationId]
        );
        await addEvent(client, operationId, 'payment_pending', { quoteId });
        await client.query('COMMIT');
        return { kind: 'claimed', operation: orderFromRow(inserted.rows[0]), quote };
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* Preserve the original database error. */ }
        throw error;
      } finally { client.release(); }
    },

    async setPaymentAuthorization(orderId, authorizationId) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await client.query(
          `UPDATE proxy_orders SET payment_authorization_id = $2, updated_at = now()
           WHERE id = $1 AND status = 'payment_pending' RETURNING id`,
          [orderId, authorizationId]
        );
        if (!result.rowCount) throw new Error('Purchase is not awaiting payment authorization.');
        await addEvent(client, orderId, 'payment_authorized');
        await client.query('COMMIT');
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* Preserve the original database error. */ }
        throw error;
      } finally { client.release(); }
    },

    async markProvisioning(orderId) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await client.query(
          `UPDATE proxy_orders
           SET status = 'provisioning', reconcile_lease_until = now() + interval '60 seconds', updated_at = now()
           WHERE id = $1 AND status = 'payment_pending' AND payment_authorization_id IS NOT NULL RETURNING id`,
          [orderId]
        );
        if (!result.rowCount) throw new Error('Purchase is not ready for provisioning.');
        await addEvent(client, orderId, 'provisioning');
        await client.query('COMMIT');
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* Preserve the original database error. */ }
        throw error;
      } finally { client.release(); }
    },

    async recordProviderOrder({ operationId, provider, providerOrderId, providerStatus }) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await client.query(
          `UPDATE proxy_orders
           SET provider = $2, provider_order_id = $3, provider_status = $4, updated_at = now()
           WHERE id = $1 AND status = 'provisioning' AND provider_order_id IS NULL RETURNING id`,
          [operationId, provider, providerOrderId, providerStatus]
        );
        if (!result.rowCount) throw new Error('Purchase is not awaiting a provider order.');
        await addEvent(client, operationId, 'provider_order_created', { provider, providerOrderId, status: providerStatus });
        await client.query('COMMIT');
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* Preserve the original database error. */ }
        throw error;
      } finally { client.release(); }
    },

    async markResidentialListAttempted(orderId, attemptedAt) {
      const result = await pool.query(
        `UPDATE proxy_orders
         SET provider_list_attempted_at = COALESCE(provider_list_attempted_at, $2), updated_at = now()
         WHERE id = $1 AND product = 'residential' AND status = 'provisioning'
         RETURNING provider_list_attempted_at`,
        [orderId, new Date(attemptedAt)]
      );
      if (!result.rowCount) throw new Error('Residential order is not ready to create its access list.');
      return new Date(result.rows[0].provider_list_attempted_at).toISOString();
    },

    async claimProvisioningBatch({ limit = 25, leaseMs = 60_000, now = Date.now() } = {}) {
      const safeLimit = Math.max(1, Math.min(100, Math.trunc(Number(limit) || 25)));
      const safeLeaseMs = Math.max(15_000, Math.min(5 * 60_000, Math.trunc(Number(leaseMs) || 60_000)));
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const selected = await client.query(
          `SELECT id FROM proxy_orders
           WHERE status = 'provisioning'
             AND payment_authorization_id IS NOT NULL
             AND (reconcile_lease_until IS NULL OR reconcile_lease_until <= $1)
           ORDER BY updated_at
           LIMIT $2
           FOR UPDATE SKIP LOCKED`,
          [new Date(now), safeLimit]
        );
        const ids = selected.rows.map(row => row.id);
        if (!ids.length) {
          await client.query('COMMIT');
          return [];
        }
        const until = new Date(Number(now) + safeLeaseMs);
        await client.query(
          `UPDATE proxy_orders SET reconcile_lease_until = $2, updated_at = now()
           WHERE id = ANY($1::uuid[])`,
          [ids, until]
        );
        const rows = await client.query('SELECT * FROM proxy_orders WHERE id = ANY($1::uuid[])', [ids]);
        await client.query('COMMIT');
        return rows.rows.map(orderFromRow);
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* Preserve the original database error. */ }
        throw error;
      } finally { client.release(); }
    },

    async recordProvisioned({ operationId, provider, providerOrderId, providerListId = null, providerStatus, credentialsCiphertext, expiresAt }) {
      const encrypted = typeof credentialsCiphertext === 'string' ? Buffer.from(credentialsCiphertext, 'utf8') : Buffer.from(credentialsCiphertext);
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await client.query(
          `UPDATE proxy_orders
           SET provider = $2, provider_order_id = $3, provider_list_id = $4, provider_status = $5,
               credentials_ciphertext = $6, expires_at = $7, updated_at = now()
           WHERE id = $1 AND status = 'provisioning' AND provider_order_id = $3 RETURNING id`,
          [operationId, provider, providerOrderId, providerListId, providerStatus, encrypted, new Date(expiresAt)]
        );
        if (!result.rowCount) throw new Error('Purchase is not in provisioning state.');
        await addEvent(client, operationId, 'provider_credentials_ready', { provider, providerOrderId });
        await client.query('COMMIT');
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* Preserve the original database error. */ }
        throw error;
      } finally { client.release(); }
    },

    async markActive(orderId, { authorizationId, paymentId, activatedAt }) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await client.query(
          `UPDATE proxy_orders
           SET status = 'active', payment_authorization_id = $2, payment_id = $3,
               activated_at = $4, failure_code = NULL, reconcile_lease_until = NULL, updated_at = now()
           WHERE id = $1 AND status = 'provisioning' AND provider_order_id IS NOT NULL
             AND credentials_ciphertext IS NOT NULL
             AND (product = 'static_isp' OR provider_list_id IS NOT NULL)
           RETURNING *`,
          [orderId, authorizationId, paymentId, new Date(activatedAt)]
        );
        if (!result.rowCount) throw new Error('Provisioned order is not ready to activate.');
        await addEvent(client, orderId, 'active');
        await client.query('COMMIT');
        return orderFromRow(result.rows[0]);
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch { /* Preserve the original database error. */ }
        throw error;
      } finally { client.release(); }
    },

    async markNeedsReview(orderId, safeCode) { return updateOrderStatus(orderId, 'needs_review', safeCode); },
    async markFailed(orderId, safeCode) { return updateOrderStatus(orderId, 'failed', safeCode); },

    async listOrdersForUser(userId) {
      const result = await pool.query(
        `SELECT id, user_id, quote_id, idempotency_key, provider_idempotency_key, provider_list_idempotency_key, provider,
                provider_order_id, provider_list_id, provider_list_attempted_at, provider_status, product, country, term_days, traffic_gb, rotation_period, amount_minor, currency,
                payment_authorization_id, payment_id, status, failure_code,
                created_at, updated_at, expires_at, activated_at
         FROM proxy_orders WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`,
        [userId]
      );
      return result.rows.map(orderFromRow);
    },

    async findOrderForUser(userId, orderId) {
      const result = await pool.query(
        'SELECT * FROM proxy_orders WHERE user_id = $1 AND id = $2',
        [userId, orderId]
      );
      return orderFromRow(result.rows[0]);
    }
  });
}
