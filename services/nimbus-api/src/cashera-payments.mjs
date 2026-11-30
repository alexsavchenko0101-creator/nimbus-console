import crypto from 'node:crypto';

/**
 * Cashera payments module for СБП (Faster Payment System) top-ups
 * https://cashera.ru/api-docs
 */
export function createCasheraPayments({ merchantId, apiKey, secretKey, webhookUrl }) {
  if (!merchantId || !apiKey || !secretKey) {
    console.warn('Cashera credentials not configured. Payment endpoints will be disabled.');
    return null;
  }

  const API_BASE = 'https://api.cashera.ru/v1';

  /**
   * Create signature for Cashera API request
   */
  function createSignature(params) {
    const sortedKeys = Object.keys(params).sort();
    const signatureString = sortedKeys.map(key => `${key}=${params[key]}`).join('&');
    return crypto.createHmac('sha256', secretKey).update(signatureString).digest('hex');
  }

  /**
   * Create a new SBP payment
   * @param {string} userId - User ID for reference
   * @param {number} amountKopecks - Amount in kopecks
   * @param {string} description - Payment description
   */
  async function createSbpPayment({ userId, amountKopecks, description }) {
    if (!Number.isSafeInteger(amountKopecks) || amountKopecks < 100) {
      throw new Error('Минимальная сумма пополнения — 1 ₽');
    }
    if (amountKopecks > 500_000_00) {
      throw new Error('Максимальная сумма пополнения — 500 000 ₽');
    }

    const orderId = `nimbus-${userId}-${Date.now()}`;
    const amount = (amountKopecks / 100).toFixed(2);

    const params = {
      merchant_id: merchantId,
      order_id: orderId,
      amount,
      currency: 'RUB',
      description: description || 'Пополнение баланса Nimbus',
      payment_method: 'sbp',
      webhook_url: webhookUrl,
      user_id: userId
    };

    params.signature = createSignature(params);

    const response = await fetch(`${API_BASE}/payments/create`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': apiKey
      },
      body: JSON.stringify(params)
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.message || `Cashera API error: ${response.status}`);
    }

    const data = await response.json();

    return {
      paymentId: data.payment_id,
      orderId: data.order_id,
      status: data.status,
      qrUrl: data.qr_code_url || null,
      qrData: data.qr_code_data || null,
      amountKopecks,
      createdAt: data.created_at || new Date().toISOString()
    };
  }

  /**
   * Get payment status
   */
  async function getPayment(paymentId) {
    const params = {
      merchant_id: merchantId,
      payment_id: paymentId
    };
    params.signature = createSignature(params);

    const url = new URL(`${API_BASE}/payments/${paymentId}`);
    url.searchParams.append('merchant_id', merchantId);
    url.searchParams.append('signature', params.signature);

    const response = await fetch(url, {
      headers: { 'X-API-Key': apiKey }
    });

    if (!response.ok) {
      throw new Error(`Failed to get payment: ${response.status}`);
    }

    const payment = await response.json();

    return {
      paymentId: payment.payment_id,
      orderId: payment.order_id,
      status: payment.status,
      paid: payment.status === 'completed',
      amountKopecks: Math.round(parseFloat(payment.amount) * 100),
      userId: payment.user_id,
      errorMessage: payment.error_message || payment.reason || null
    };
  }

  /**
   * Check payment status and return normalized result
   * Maps Cashera statuses to our internal statuses
   */
  async function checkPaymentStatus(paymentId) {
    try {
      const payment = await getPayment(paymentId);
      
      // Map Cashera status to our internal status
      let normalizedStatus = payment.status;
      if (payment.status === 'pending' || payment.status === 'created') {
        normalizedStatus = 'pending';
      } else if (payment.status === 'completed' || payment.status === 'paid') {
        normalizedStatus = 'completed';
      } else if (payment.status === 'failed' || payment.status === 'error') {
        normalizedStatus = 'failed';
      } else if (payment.status === 'cancelled' || payment.status === 'canceled') {
        normalizedStatus = 'cancelled';
      } else if (payment.status === 'expired') {
        normalizedStatus = 'expired';
      }
      
      return {
        success: true,
        paymentId: payment.paymentId,
        orderId: payment.orderId,
        status: normalizedStatus,
        originalStatus: payment.status,
        amountKopecks: payment.amountKopecks,
        userId: payment.userId,
        errorMessage: payment.errorMessage
      };
    } catch (error) {
      console.error(`[Cashera] Failed to check payment status: paymentId=${paymentId}`, error);
      return {
        success: false,
        paymentId,
        error: error.message
      };
    }
  }

  /**
   * Verify webhook signature from Cashera
   */
  function verifyWebhook(body, receivedSignature) {
    if (typeof receivedSignature !== 'string' || receivedSignature.length !== 64) return false;
    const expectedSignature = createSignature(body);
    try {
      return crypto.timingSafeEqual(
        Buffer.from(expectedSignature, 'hex'),
        Buffer.from(receivedSignature, 'hex')
      );
    } catch {
      return false;
    }
  }

  return {
    createSbpPayment,
    getPayment,
    checkPaymentStatus,
    verifyWebhook,
    enabled: true
  };
}
