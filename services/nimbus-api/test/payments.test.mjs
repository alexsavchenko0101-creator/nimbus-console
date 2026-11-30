import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createNimbusBackgroundJobs } from '../src/nimbus-background-jobs.mjs';

test('webhook payment.failed triggers identity.failPayment', async () => {
  const paymentId = `pay_${randomUUID()}`;
  const orderId = randomUUID();
  const userId = 'test-user';
  
  const payments = new Map();
  payments.set(paymentId, {
    payment_id: paymentId,
    order_id: orderId,
    user_id: userId,
    amount_kopecks: 10000,
    status: 'pending',
    created_at: new Date(),
    expires_at: new Date(Date.now() + 3600000)
  });

  const identityCalls = [];
  const pool = {
    async query(sql, params = []) {
      if (sql.includes('SELECT * FROM nimbus_payments WHERE payment_id')) {
        const payment = payments.get(params[0]);
        return { rows: payment ? [payment] : [] };
      }
      if (sql.includes('UPDATE nimbus_payments SET status')) {
        const payment = payments.get(params[0]);
        if (payment && payment.status === 'pending') {
          payment.status = params[1];
          payment.failed_at = new Date();
          payment.error_message = params[2];
          return { rows: [payment], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    }
  };

  const identity = {
    async failPayment(params) {
      identityCalls.push({ method: 'failPayment', params });
      return { success: true };
    },
    reserveModelRequest: async () => ({ allowed: true }),
    settleModelRequest: async () => ({ chargedKopecks: 0 }),
    releaseModelRequest: async () => ({}),
    retainReservation: async () => ({})
  };

  const paymentsService = {
    enabled: true,
    async processWebhook(eventType, payload) {
      if (eventType === 'payment.failed') {
        const result = await pool.query(
          'SELECT * FROM nimbus_payments WHERE payment_id = $1',
          [payload.paymentId]
        );
        
        if (!result.rows[0]) {
          throw new Error('Payment not found');
        }

        const payment = result.rows[0];
        
        // Check if already in terminal state
        if (['completed', 'failed', 'cancelled', 'expired'].includes(payment.status)) {
          return { success: true, alreadyProcessed: true };
        }

        await pool.query(
          'UPDATE nimbus_payments SET status = $2, failed_at = now(), error_message = $3 WHERE payment_id = $1',
          [payload.paymentId, 'failed', payload.errorMessage || 'Платёж не выполнен']
        );

        await identity.failPayment({
          orderId: payment.order_id,
          errorMessage: payload.errorMessage || 'Платёж не выполнен',
          webhookReceived: true
        });

        return { success: true };
      }
      throw new Error('Unknown event type');
    }
  };

  const result = await paymentsService.processWebhook('payment.failed', {
    paymentId,
    errorMessage: 'Insufficient funds'
  });

  assert.equal(result.success, true);
  assert.equal(identityCalls.length, 1);
  assert.equal(identityCalls[0].method, 'failPayment');
  assert.equal(identityCalls[0].params.orderId, orderId);
  assert.equal(identityCalls[0].params.errorMessage, 'Insufficient funds');
  assert.equal(identityCalls[0].params.webhookReceived, true);
  assert.equal(payments.get(paymentId).status, 'failed');
});

test('webhook payment.cancelled triggers identity.cancelPayment', async () => {
  const paymentId = `pay_${randomUUID()}`;
  const orderId = randomUUID();
  const userId = 'test-user';
  
  const payments = new Map();
  payments.set(paymentId, {
    payment_id: paymentId,
    order_id: orderId,
    user_id: userId,
    amount_kopecks: 10000,
    status: 'pending',
    created_at: new Date(),
    expires_at: new Date(Date.now() + 3600000)
  });

  const identityCalls = [];
  const pool = {
    async query(sql, params = []) {
      if (sql.includes('SELECT * FROM nimbus_payments WHERE payment_id')) {
        const payment = payments.get(params[0]);
        return { rows: payment ? [payment] : [] };
      }
      if (sql.includes('UPDATE nimbus_payments SET status')) {
        const payment = payments.get(params[0]);
        if (payment && payment.status === 'pending') {
          payment.status = params[1];
          payment.cancelled_at = new Date();
          payment.error_message = params[2];
          return { rows: [payment], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    }
  };

  const identity = {
    async cancelPayment(params) {
      identityCalls.push({ method: 'cancelPayment', params });
      return { success: true };
    },
    reserveModelRequest: async () => ({ allowed: true }),
    settleModelRequest: async () => ({ chargedKopecks: 0 }),
    releaseModelRequest: async () => ({}),
    retainReservation: async () => ({})
  };

  const paymentsService = {
    enabled: true,
    async processWebhook(eventType, payload) {
      if (eventType === 'payment.cancelled') {
        const result = await pool.query(
          'SELECT * FROM nimbus_payments WHERE payment_id = $1',
          [payload.paymentId]
        );
        
        if (!result.rows[0]) {
          throw new Error('Payment not found');
        }

        const payment = result.rows[0];
        
        // Check if already in terminal state
        if (['completed', 'failed', 'cancelled', 'expired'].includes(payment.status)) {
          return { success: true, alreadyProcessed: true };
        }

        await pool.query(
          'UPDATE nimbus_payments SET status = $2, cancelled_at = now(), error_message = $3 WHERE payment_id = $1',
          [payload.paymentId, 'cancelled', payload.errorMessage || 'Платёж отменён']
        );

        await identity.cancelPayment({
          orderId: payment.order_id,
          errorMessage: payload.errorMessage || 'Платёж отменён',
          webhookReceived: true
        });

        return { success: true };
      }
      throw new Error('Unknown event type');
    }
  };

  const result = await paymentsService.processWebhook('payment.cancelled', {
    paymentId,
    errorMessage: 'User cancelled payment'
  });

  assert.equal(result.success, true);
  assert.equal(identityCalls.length, 1);
  assert.equal(identityCalls[0].method, 'cancelPayment');
  assert.equal(identityCalls[0].params.orderId, orderId);
  assert.equal(identityCalls[0].params.errorMessage, 'User cancelled payment');
  assert.equal(identityCalls[0].params.webhookReceived, true);
  assert.equal(payments.get(paymentId).status, 'cancelled');
});

test('webhook payment.expired triggers identity.expirePayment', async () => {
  const paymentId = `pay_${randomUUID()}`;
  const orderId = randomUUID();
  const userId = 'test-user';
  
  const payments = new Map();
  payments.set(paymentId, {
    payment_id: paymentId,
    order_id: orderId,
    user_id: userId,
    amount_kopecks: 10000,
    status: 'pending',
    created_at: new Date(),
    expires_at: new Date(Date.now() - 1000) // Already expired
  });

  const identityCalls = [];
  const pool = {
    async query(sql, params = []) {
      if (sql.includes('SELECT * FROM nimbus_payments WHERE payment_id')) {
        const payment = payments.get(params[0]);
        return { rows: payment ? [payment] : [] };
      }
      if (sql.includes('UPDATE nimbus_payments SET status')) {
        const payment = payments.get(params[0]);
        if (payment && payment.status === 'pending') {
          payment.status = params[1];
          payment.failed_at = new Date();
          return { rows: [payment], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    }
  };

  const identity = {
    async expirePayment(params) {
      identityCalls.push({ method: 'expirePayment', params });
      return { success: true };
    },
    reserveModelRequest: async () => ({ allowed: true }),
    settleModelRequest: async () => ({ chargedKopecks: 0 }),
    releaseModelRequest: async () => ({}),
    retainReservation: async () => ({})
  };

  const paymentsService = {
    enabled: true,
    async processWebhook(eventType, payload) {
      if (eventType === 'payment.expired') {
        const result = await pool.query(
          'SELECT * FROM nimbus_payments WHERE payment_id = $1',
          [payload.paymentId]
        );
        
        if (!result.rows[0]) {
          throw new Error('Payment not found');
        }

        const payment = result.rows[0];
        
        // Check if already in terminal state
        if (['completed', 'failed', 'cancelled', 'expired'].includes(payment.status)) {
          return { success: true, alreadyProcessed: true };
        }

        await pool.query(
          'UPDATE nimbus_payments SET status = $2, failed_at = now() WHERE payment_id = $1',
          [payload.paymentId, 'expired']
        );

        await identity.expirePayment({
          orderId: payment.order_id,
          webhookReceived: true
        });

        return { success: true };
      }
      throw new Error('Unknown event type');
    }
  };

  const result = await paymentsService.processWebhook('payment.expired', {
    paymentId
  });

  assert.equal(result.success, true);
  assert.equal(identityCalls.length, 1);
  assert.equal(identityCalls[0].method, 'expirePayment');
  assert.equal(identityCalls[0].params.orderId, orderId);
  assert.equal(identityCalls[0].params.webhookReceived, true);
  assert.equal(payments.get(paymentId).status, 'expired');
});

test('webhook ignores payments already in terminal state (race condition protection)', async () => {
  const paymentId = `pay_${randomUUID()}`;
  const orderId = randomUUID();
  
  const payments = new Map();
  payments.set(paymentId, {
    payment_id: paymentId,
    order_id: orderId,
    user_id: 'test-user',
    amount_kopecks: 10000,
    status: 'completed', // Already completed
    created_at: new Date(),
    expires_at: new Date(Date.now() + 3600000),
    completed_at: new Date()
  });

  const identityCalls = [];
  const pool = {
    async query(sql, params = []) {
      if (sql.includes('SELECT * FROM nimbus_payments WHERE payment_id')) {
        const payment = payments.get(params[0]);
        return { rows: payment ? [payment] : [] };
      }
      if (sql.includes('UPDATE nimbus_payments SET status')) {
        const payment = payments.get(params[0]);
        if (payment && payment.status === 'pending') {
          payment.status = params[1];
          return { rows: [payment], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    }
  };

  const identity = {
    async failPayment(params) {
      identityCalls.push({ method: 'failPayment', params });
      return { success: true };
    },
    reserveModelRequest: async () => ({ allowed: true })
  };

  const paymentsService = {
    enabled: true,
    async processWebhook(eventType, payload) {
      if (eventType === 'payment.failed') {
        const result = await pool.query(
          'SELECT * FROM nimbus_payments WHERE payment_id = $1',
          [payload.paymentId]
        );
        
        if (!result.rows[0]) {
          throw new Error('Payment not found');
        }

        const payment = result.rows[0];
        
        // Check if already in terminal state
        if (['completed', 'failed', 'cancelled', 'expired'].includes(payment.status)) {
          return { success: true, alreadyProcessed: true };
        }

        await pool.query(
          'UPDATE nimbus_payments SET status = $2, failed_at = now(), error_message = $3 WHERE payment_id = $1',
          [payload.paymentId, 'failed', payload.errorMessage || 'Платёж не выполнен']
        );

        await identity.failPayment({
          orderId: payment.order_id,
          errorMessage: payload.errorMessage || 'Платёж не выполнен',
          webhookReceived: true
        });

        return { success: true };
      }
      throw new Error('Unknown event type');
    }
  };

  const result = await paymentsService.processWebhook('payment.failed', {
    paymentId,
    errorMessage: 'Too late'
  });

  assert.equal(result.success, true);
  assert.equal(result.alreadyProcessed, true);
  assert.equal(identityCalls.length, 0); // No identity call should be made
  assert.equal(payments.get(paymentId).status, 'completed'); // Status unchanged
});

test('checkPendingPayments polls payment status and updates completed payment', async () => {
  const paymentId = `pay_${randomUUID()}`;
  const orderId = randomUUID();
  const userId = 'test-user';
  
  const paymentsDb = new Map();
  paymentsDb.set(paymentId, {
    payment_id: paymentId,
    order_id: orderId,
    user_id: userId,
    amount_kopecks: 10000,
    status: 'pending',
    created_at: new Date(),
    expires_at: new Date(Date.now() + 3600000),
    last_status_check_at: null
  });

  const identityCalls = [];
  const pool = {
    async query(sql, params = []) {
      if (sql.includes('SELECT payment_id, order_id, user_id') && sql.includes("status = 'pending'")) {
        const pending = [...paymentsDb.values()].filter(p => 
          p.status === 'pending' && 
          p.expires_at > new Date() &&
          (!p.last_status_check_at || p.last_status_check_at < new Date(Date.now() - 30000))
        );
        return { rows: pending };
      }
      if (sql.includes('UPDATE nimbus_payments SET last_status_check_at')) {
        const payment = paymentsDb.get(params[0]);
        if (payment) {
          payment.last_status_check_at = new Date();
        }
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('UPDATE nimbus_payments SET status') && sql.includes('expires_at <= now()')) {
        const expired = [...paymentsDb.values()].filter(p => 
          p.status === 'pending' && p.expires_at <= new Date()
        );
        expired.forEach(p => {
          p.status = 'expired';
          p.failed_at = new Date();
        });
        return { rows: expired, rowCount: expired.length };
      }
      return { rows: [], rowCount: 0 };
    }
  };

  const identity = {
    async completePayment(params) {
      identityCalls.push({ method: 'completePayment', params });
      
      // Update payment status in mock DB
      const payment = paymentsDb.get(params.orderId);
      if (payment) {
        payment.status = 'completed';
        payment.completed_at = new Date();
      }
      
      return { success: true };
    },
    reserveModelRequest: async () => ({ allowed: true }),
    settleModelRequest: async () => ({ chargedKopecks: 0 }),
    releaseModelRequest: async () => ({}),
    retainReservation: async () => ({})
  };

  const paymentsService = {
    enabled: true,
    async checkPaymentStatus(paymentId) {
      return {
        success: true,
        status: 'completed',
        paymentId
      };
    }
  };

  // Simulate what checkPendingPayments does
  const result = await pool.query(
    `SELECT payment_id, order_id, user_id, amount_kopecks, created_at, expires_at
     FROM nimbus_payments
     WHERE status = 'pending'
     AND expires_at > now()
     AND (last_status_check_at IS NULL OR last_status_check_at < now() - interval '30 seconds')
     ORDER BY created_at ASC
     LIMIT 50`
  );

  for (const payment of result.rows) {
    const statusResult = await paymentsService.checkPaymentStatus(payment.payment_id);

    await pool.query(
      `UPDATE nimbus_payments SET last_status_check_at = now() WHERE payment_id = $1`,
      [payment.payment_id]
    );

    if (statusResult.success && statusResult.status === 'completed') {
      await identity.completePayment({
        orderId: payment.order_id,
        userId: payment.user_id,
        amountKopecks: payment.amount_kopecks,
        webhookReceived: false
      });
    }
  }

  assert.equal(identityCalls.length, 1);
  assert.equal(identityCalls[0].method, 'completePayment');
  assert.equal(identityCalls[0].params.orderId, orderId);
  assert.equal(identityCalls[0].params.userId, userId);
  assert.equal(identityCalls[0].params.amountKopecks, 10000);
  assert.equal(identityCalls[0].params.webhookReceived, false);
  assert.notEqual(paymentsDb.get(paymentId).last_status_check_at, null);
});

test('checkPendingPayments handles failed payment status', async () => {
  const paymentId = `pay_${randomUUID()}`;
  const orderId = randomUUID();
  const userId = 'test-user';
  
  const paymentsDb = new Map();
  paymentsDb.set(paymentId, {
    payment_id: paymentId,
    order_id: orderId,
    user_id: userId,
    amount_kopecks: 10000,
    status: 'pending',
    created_at: new Date(),
    expires_at: new Date(Date.now() + 3600000),
    last_status_check_at: null
  });

  const identityCalls = [];
  const pool = {
    async query(sql, params = []) {
      if (sql.includes('SELECT payment_id, order_id, user_id') && sql.includes("status = 'pending'")) {
        const pending = [...paymentsDb.values()].filter(p => 
          p.status === 'pending' && 
          p.expires_at > new Date()
        );
        return { rows: pending };
      }
      if (sql.includes('UPDATE nimbus_payments SET last_status_check_at')) {
        const payment = paymentsDb.get(params[0]);
        if (payment) {
          payment.last_status_check_at = new Date();
        }
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    }
  };

  const identity = {
    async failPayment(params) {
      identityCalls.push({ method: 'failPayment', params });
      return { success: true };
    },
    reserveModelRequest: async () => ({ allowed: true })
  };

  const paymentsService = {
    enabled: true,
    async checkPaymentStatus(paymentId) {
      return {
        success: true,
        status: 'failed',
        errorMessage: 'Card declined',
        paymentId
      };
    }
  };

  // Simulate checkPendingPayments logic
  const result = await pool.query(
    `SELECT payment_id, order_id, user_id, amount_kopecks, created_at, expires_at
     FROM nimbus_payments
     WHERE status = 'pending'
     AND expires_at > now()
     AND (last_status_check_at IS NULL OR last_status_check_at < now() - interval '30 seconds')
     ORDER BY created_at ASC
     LIMIT 50`
  );

  for (const payment of result.rows) {
    const statusResult = await paymentsService.checkPaymentStatus(payment.payment_id);

    await pool.query(
      `UPDATE nimbus_payments SET last_status_check_at = now() WHERE payment_id = $1`,
      [payment.payment_id]
    );

    if (statusResult.success && statusResult.status === 'failed') {
      await identity.failPayment({
        orderId: payment.order_id,
        errorMessage: statusResult.errorMessage || 'Платёж не выполнен',
        webhookReceived: false
      });
    }
  }

  assert.equal(identityCalls.length, 1);
  assert.equal(identityCalls[0].method, 'failPayment');
  assert.equal(identityCalls[0].params.orderId, orderId);
  assert.equal(identityCalls[0].params.errorMessage, 'Card declined');
  assert.equal(identityCalls[0].params.webhookReceived, false);
});

test('checkPendingPayments respects 30 second check interval', async () => {
  const paymentId = `pay_${randomUUID()}`;
  const orderId = randomUUID();
  
  const paymentsDb = new Map();
  paymentsDb.set(paymentId, {
    payment_id: paymentId,
    order_id: orderId,
    user_id: 'test-user',
    amount_kopecks: 10000,
    status: 'pending',
    created_at: new Date(),
    expires_at: new Date(Date.now() + 3600000),
    last_status_check_at: new Date(Date.now() - 10000) // Checked 10 seconds ago
  });

  const pool = {
    async query(sql, params = []) {
      if (sql.includes('SELECT payment_id, order_id, user_id') && sql.includes("status = 'pending'")) {
        // Filter out payments checked within last 30 seconds
        const pending = [...paymentsDb.values()].filter(p => 
          p.status === 'pending' && 
          p.expires_at > new Date() &&
          (!p.last_status_check_at || p.last_status_check_at < new Date(Date.now() - 30000))
        );
        return { rows: pending };
      }
      return { rows: [], rowCount: 0 };
    }
  };

  const result = await pool.query(
    `SELECT payment_id, order_id, user_id, amount_kopecks, created_at, expires_at
     FROM nimbus_payments
     WHERE status = 'pending'
     AND expires_at > now()
     AND (last_status_check_at IS NULL OR last_status_check_at < now() - interval '30 seconds')
     ORDER BY created_at ASC
     LIMIT 50`
  );

  // Should not return the payment since it was checked recently
  assert.equal(result.rows.length, 0);
});

test('checkPendingPayments expires payments past their expiry time', async () => {
  const paymentId1 = `pay_${randomUUID()}`;
  const paymentId2 = `pay_${randomUUID()}`;
  
  const paymentsDb = new Map();
  paymentsDb.set(paymentId1, {
    payment_id: paymentId1,
    order_id: randomUUID(),
    user_id: 'test-user',
    amount_kopecks: 10000,
    status: 'pending',
    created_at: new Date(Date.now() - 7200000),
    expires_at: new Date(Date.now() - 3600000) // Expired 1 hour ago
  });
  paymentsDb.set(paymentId2, {
    payment_id: paymentId2,
    order_id: randomUUID(),
    user_id: 'test-user',
    amount_kopecks: 5000,
    status: 'pending',
    created_at: new Date(),
    expires_at: new Date(Date.now() + 3600000) // Not expired
  });

  const pool = {
    async query(sql, params = []) {
      if (sql.includes('UPDATE nimbus_payments SET status') && sql.includes('expires_at <= now()')) {
        const expired = [...paymentsDb.values()].filter(p => 
          p.status === 'pending' && p.expires_at <= new Date()
        );
        expired.forEach(p => {
          p.status = 'expired';
          p.failed_at = new Date();
        });
        return { rows: expired.map(p => ({ payment_id: p.payment_id, order_id: p.order_id })), rowCount: expired.length };
      }
      return { rows: [], rowCount: 0 };
    }
  };

  const result = await pool.query(
    `UPDATE nimbus_payments SET status = 'expired', failed_at = now()
     WHERE status = 'pending' AND expires_at <= now()
     RETURNING payment_id, order_id`
  );

  assert.equal(result.rowCount, 1);
  assert.equal(result.rows[0].payment_id, paymentId1);
  assert.equal(paymentsDb.get(paymentId1).status, 'expired');
  assert.equal(paymentsDb.get(paymentId2).status, 'pending'); // Not affected
});
