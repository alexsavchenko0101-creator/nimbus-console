import { randomUUID } from 'node:crypto';

const ALLOWED_TERMS = new Set([30, 60, 90]);
const AMBIGUOUS_PROVIDER_ERRORS = new Set(['provider_timeout', 'provider_unreachable']);

export class ProxyCommerceError extends Error {
  constructor(message, { status = 400, code = 'invalid_request' } = {}) {
    super(message);
    this.name = 'ProxyCommerceError';
    this.status = status;
    this.code = code;
  }
}

function requireUserId(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 128) {
    throw new ProxyCommerceError('Authentication is required.', { status: 401, code: 'unauthenticated' });
  }
  return value.trim();
}

function requireCountry(value) {
  if ((typeof value !== 'string' && typeof value !== 'number') || !String(value).trim() || String(value).length > 64) {
    throw new ProxyCommerceError('Choose a supported proxy country.');
  }
  return String(value).trim();
}

function requireTerm(value) {
  const term = Number(value);
  if (!ALLOWED_TERMS.has(term)) throw new ProxyCommerceError('Choose a supported rental term.');
  return term;
}

function requirePositiveInteger(value, name, max = Number.MAX_SAFE_INTEGER) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1 || number > max) throw new ProxyCommerceError(`${name} must be a positive whole number.`);
  return number;
}

function requireIdempotencyKey(value) {
  if (typeof value !== 'string' || value.length < 8 || value.length > 128 || !/^[a-zA-Z0-9._:-]+$/.test(value)) {
    throw new ProxyCommerceError('A valid purchase idempotency key is required.');
  }
  return value;
}

function requireUuid(value, name) {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value)) {
    throw new ProxyCommerceError(`A valid ${name} is required.`);
  }
  return value;
}

function publicQuote(quote) {
  return {
    id: quote.id,
    product: quote.product,
    country: quote.country,
    termDays: quote.termDays,
    trafficGb: quote.trafficGb,
    rotationPeriod: quote.rotationPeriod,
    amountMinor: quote.amountMinor,
    currency: quote.currency,
    expiresAt: quote.expiresAt
  };
}

function publicOrder(order) {
  return {
    id: order.id,
    status: order.status,
    product: order.product,
    country: order.country,
    termDays: order.termDays,
    trafficGb: order.trafficGb,
    rotationPeriod: order.rotationPeriod,
    amountMinor: order.amountMinor,
    currency: order.currency,
    expiresAt: order.expiresAt || null,
    createdAt: order.createdAt
  };
}

function positivePort(value) {
  const port = Number(value);
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : null;
}

function extractOneProxy(response) {
  const rows = Array.isArray(response) ? response : Array.isArray(response?.proxies) ? response.proxies : response ? [response] : [];
  if (rows.length !== 1) throw new ProxyCommerceError('Provider returned an unexpected number of proxies.', { status: 502, code: 'provider_response_invalid' });
  const row = rows[0];
  const credentials = {
    host: String(row?.ip ?? row?.host ?? row?.address ?? ''),
    httpPort: positivePort(row?.http_port ?? row?.port_http ?? row?.ports?.http),
    socks5Port: positivePort(row?.socks5_port ?? row?.port_socks ?? row?.port_socks5 ?? row?.ports?.socks5),
    username: String(row?.login ?? row?.username ?? ''),
    password: String(row?.password ?? '')
  };
  if (!credentials.host || credentials.host.length > 255 || /[\0\r\n]/.test(credentials.host) ||
      !credentials.httpPort || !credentials.socks5Port || !credentials.username || !credentials.password ||
      credentials.username.length > 255 || credentials.password.length > 1024 || /[\0\r\n]/.test(credentials.username + credentials.password)) {
    throw new ProxyCommerceError('Provider returned incomplete proxy credentials.', { status: 502, code: 'provider_response_invalid' });
  }
  return credentials;
}

function extractResidentialProxy(response) {
  const list = response?.list ?? response;
  const range = list?.port_range;
  const host = String(list?.host ?? '');
  const port = positivePort(range?.from);
  const username = String(list?.login ?? '');
  const password = String(list?.password ?? '');
  if (!host || host.length > 255 || /[\0\r\n]/.test(host) || !port ||
      !username || username.length > 255 || !password || password.length > 1024 || /[\0\r\n]/.test(username + password)) {
    throw new ProxyCommerceError('Provider returned incomplete residential access credentials.', { status: 502, code: 'provider_response_invalid' });
  }
  return {
    type: 'residential',
    host,
    httpPort: port,
    username,
    password,
    country: list?.country ?? null,
    rotationPeriod: Number(list?.rotation_period) || null,
    portRange: range
  };
}

function extractResidentialCredential(response, rotationPeriod, country) {
  const rows = Array.isArray(response) ? response : Array.isArray(response?.credentials) ? response.credentials : response ? [response] : [];
  const usable = rows.filter(row => positivePort(row?.port) && row?.host && row?.login && row?.password)
    .sort((left, right) => Number(left.port) - Number(right.port));
  if (!usable.length) throw new ProxyCommerceError('Provider returned no residential access credentials.', { status: 502, code: 'provider_response_invalid' });
  const row = usable[0];
  return {
    type: 'residential', host: String(row.host), httpPort: positivePort(row.port),
    username: String(row.login), password: String(row.password), country,
    rotationPeriod: rotationPeriod || null
  };
}

function providerOrderId(value) {
  const id = Number(value?.order_id ?? value?.orderId ?? value?.id);
  if (!Number.isSafeInteger(id) || id < 1) throw new ProxyCommerceError('Provider returned an invalid order reference.', { status: 502, code: 'provider_response_invalid' });
  return id;
}

/**
 * Hosted Nimbus commerce domain layer. The repository must implement the
 * atomic ownership/idempotency operations described in services/nimbus-api/README.md.
 * No provider key, provider quote, payment token, or proxy password is returned
 * by these public methods.
 */
export function createProxyCommerceService({ provider, repository, billing, credentialVault, pricing, now = () => Date.now() } = {}) {
  if (!provider || !repository || !billing || !credentialVault || !pricing) {
    throw new TypeError('Provider, repository, billing, credentialVault, and pricing adapters are required.');
  }

  async function getCatalog() {
    const [staticCountries, staticTariffs, residentialCountries, residentialTariffs] = await Promise.all([
      provider.getV3StaticIspCountries(),
      provider.getV3StaticIspTariffs(),
      provider.getV3ResidentialCountries(),
      provider.getV3ResidentialTariffs()
    ]);
    return {
      staticIsp: { countries: staticCountries, tariffs: staticTariffs },
      residential: { countries: residentialCountries, tariffs: residentialTariffs }
    };
  }

  async function createQuote({ userId: rawUserId, product: rawProduct = 'static_isp', country: rawCountry, termDays: rawTerm, trafficGb: rawTrafficGb, rotationPeriod: rawRotationPeriod } = {}) {
    const userId = requireUserId(rawUserId);
    const product = String(rawProduct);
    if (!['static_isp', 'residential'].includes(product)) throw new ProxyCommerceError('Choose a supported proxy product.');
    let country = requireCountry(rawCountry);
    const termDays = requireTerm(rawTerm);
    let trafficGb = null;
    let rotationPeriod = null;
    let providerQuote;
    if (product === 'static_isp') {
      providerQuote = await provider.quoteV3StaticIsp({ count: 1, country, period: termDays });
    } else {
      if (!/^[A-Za-z]{2}$/.test(country)) throw new ProxyCommerceError('Residential country must use its ISO alpha-2 code.');
      country = country.toUpperCase();
      trafficGb = requirePositiveInteger(rawTrafficGb, 'trafficGb', 1_000_000);
      rotationPeriod = rawRotationPeriod === undefined ? 60 : Number(rawRotationPeriod);
      if (!Number.isInteger(rotationPeriod) || rotationPeriod < 1 || rotationPeriod > 60) throw new ProxyCommerceError('Residential rotation must be between 1 and 60 minutes.');
      providerQuote = await provider.quoteV3Residential({ traffic: trafficGb, period: termDays });
    }
    if (providerQuote == null) throw new ProxyCommerceError('Provider returned an empty price quote.', { status: 502, code: 'provider_response_invalid' });
    const customerPrice = await pricing.calculate({ product, providerQuote, country, termDays, trafficGb, rotationPeriod });
    if (!Number.isSafeInteger(customerPrice?.amountMinor) || customerPrice.amountMinor < 1 ||
        typeof customerPrice.currency !== 'string' || !/^[A-Z]{3}$/.test(customerPrice.currency)) {
      throw new ProxyCommerceError('Nimbus pricing is not configured for this product.', { status: 503, code: 'pricing_unavailable' });
    }
    const createdAt = now();
    const quote = await repository.createQuote({
      id: randomUUID(), userId, country, termDays,
      product, trafficGb, rotationPeriod,
      providerQuote,
      providerCost: customerPrice.providerCost ?? null,
      amountMinor: customerPrice.amountMinor,
      currency: customerPrice.currency,
      createdAt,
      expiresAt: createdAt + 5 * 60_000
    });
    return publicQuote(quote);
  }

  async function purchase({ userId: rawUserId, quoteId, idempotencyKey: rawIdempotencyKey } = {}) {
    const userId = requireUserId(rawUserId);
    const key = requireIdempotencyKey(rawIdempotencyKey);
    quoteId = requireUuid(quoteId, 'quote');

    // This must be a database transaction. It checks quote ownership/expiry,
    // binds the idempotency key to the quote and creates one durable operation.
    const claim = await repository.claimPurchase({
      userId,
      quoteId,
      idempotencyKey: key,
      operationId: randomUUID(),
      providerIdempotencyKey: randomUUID(),
      providerListIdempotencyKey: randomUUID(),
      now: now()
    });
    if (claim.kind === 'existing') return publicOrder(claim.order || claim.operation);
    if (claim.kind !== 'claimed' || !claim.operation || !claim.quote) {
      const code = claim.code || 'purchase_conflict';
      const status = code === 'quote_expired' ? 409 : code === 'quote_not_found' ? 404 : 409;
      throw new ProxyCommerceError('This quote cannot be purchased. Request a new quote and try again.', { status, code });
    }

    const { operation, quote } = claim;
    let authorizationId = operation.paymentAuthorizationId || null;
    let paymentAuthorizationAttempted = false;
    let providerCallStarted = false;
    try {
      if (!authorizationId) {
        paymentAuthorizationAttempted = true;
        const authorization = await billing.authorize({
          userId,
          amountMinor: quote.amountMinor,
          currency: quote.currency,
          idempotencyKey: operation.id
        });
        authorizationId = String(authorization?.id || '');
        if (!authorizationId) throw new Error('Payment authorization was not created.');
        await repository.setPaymentAuthorization(operation.id, authorizationId);
      }

      await repository.markProvisioning(operation.id);
      providerCallStarted = true;
      const providerOrder = quote.product === 'residential'
        ? await provider.buyV3Residential({ traffic: quote.trafficGb, period: quote.termDays }, operation.providerIdempotencyKey)
        : await provider.buyV3StaticIsp({ country: quote.country, period: quote.termDays, count: 1 }, operation.providerIdempotencyKey);
      const remoteOrderId = providerOrderId(providerOrder);
      await repository.recordProviderOrder({
        operationId: operation.id,
        provider: 'proxys.world',
        providerOrderId: remoteOrderId,
        providerStatus: String(providerOrder?.status || 'UNKNOWN')
      });
      return publicOrder({ ...quote, ...operation, status: 'provisioning' });
    } catch (error) {
      const ambiguous = AMBIGUOUS_PROVIDER_ERRORS.has(error?.code);
      const definitiveProviderRejection = [400, 401, 403, 404, 422].includes(Number(error?.status));
      const uncertainPaymentAuthorization = paymentAuthorizationAttempted && !authorizationId && error?.code !== 'payment_declined';
      const uncertainProviderResult = providerCallStarted && !definitiveProviderRejection;
      const needsReconciliation = ambiguous || uncertainPaymentAuthorization || uncertainProviderResult;
      if (uncertainPaymentAuthorization) {
        await repository.markNeedsReview(operation.id, 'payment_authorization_uncertain');
      } else if (uncertainProviderResult) {
        // Leave the durable operation in provisioning. The worker repeats the
        // same v3 request with its original idempotency key within 24 hours.
      } else {
        let releaseFailed = false;
        if (authorizationId) {
          try { await billing.release({ authorizationId, idempotencyKey: operation.id }); }
          catch { releaseFailed = true; }
        }
        if (releaseFailed) await repository.markNeedsReview(operation.id, 'payment_release_failed');
        else await repository.markFailed(operation.id, error?.code === 'provider_unauthorized' ? 'provider_configuration_error' : 'provisioning_failed');
      }
      if (error instanceof ProxyCommerceError && error.status < 500) throw error;
      throw new ProxyCommerceError(
        needsReconciliation ? 'Purchase status is being checked. Do not submit another payment.' : 'Nimbus could not provision this proxy. The purchase was stopped for review.',
        { status: needsReconciliation ? 202 : 502, code: needsReconciliation ? 'purchase_reconciliation_pending' : 'provisioning_failed' }
      );
    }
  }

  async function listOrders({ userId: rawUserId } = {}) {
    const userId = requireUserId(rawUserId);
    const orders = await repository.listOrdersForUser(userId);
    return orders.map(publicOrder);
  }

  async function getOrderCredentials({ userId: rawUserId, orderId } = {}) {
    const userId = requireUserId(rawUserId);
    orderId = requireUuid(orderId, 'order');
    const order = await repository.findOrderForUser(userId, orderId);
    if (!order) throw new ProxyCommerceError('Order not found.', { status: 404, code: 'order_not_found' });
    if (order.status !== 'active' || !order.credentialsCiphertext) {
      throw new ProxyCommerceError('Proxy credentials are not available for this order.', { status: 409, code: 'credentials_unavailable' });
    }
    const credentials = await credentialVault.decrypt(order.credentialsCiphertext);
    return { order: publicOrder(order), credentials };
  }

  async function reconcileProvisioningBatch() {
    const operations = await repository.claimProvisioningBatch({ limit: 25, leaseMs: 60_000, now: now() });
    const results = { activated: 0, pending: 0, needsReview: 0, retryLater: 0 };
    for (const operation of operations) {
      try {
        if (!operation.providerOrderId) {
          // v3-beta retains idempotency results for 24h. Recover a lost purchase
          // response only within that window; beyond it an operator must inspect
          // the shared provider account before any retry.
          const age = now() - Date.parse(operation.createdAt);
          if (!Number.isFinite(age) || age >= 23 * 60 * 60_000) {
            await repository.markNeedsReview(operation.id, 'provider_idempotency_window_expired');
            results.needsReview += 1;
            continue;
          }
          const recovered = operation.product === 'residential'
            ? await provider.buyV3Residential({ traffic: operation.trafficGb, period: operation.termDays }, operation.providerIdempotencyKey)
            : await provider.buyV3StaticIsp({ country: operation.country, period: operation.termDays, count: 1 }, operation.providerIdempotencyKey);
          operation.providerOrderId = providerOrderId(recovered);
          await repository.recordProviderOrder({
            operationId: operation.id,
            provider: 'proxys.world',
            providerOrderId: operation.providerOrderId,
            providerStatus: String(recovered?.status || 'UNKNOWN')
          });
        }
        const providerOrder = operation.product === 'residential'
          ? await provider.getV3ResidentialOrder(operation.providerOrderId)
          : await provider.getV3StaticIspOrder(operation.providerOrderId);
        const status = String(providerOrder?.status || 'UNKNOWN').toUpperCase();
        const ready = status === 'IN_WORK' && (operation.product === 'residential' || providerOrder?.proxies?.proxies_ready === true);
        if (!ready) {
          if (status === 'PENDING') {
            // The lease expires on its own; this keeps a fast worker schedule
            // from polling a still-provisioning provider order continuously.
            results.pending += 1;
          } else {
            const code = status === 'PAID' ? 'provider_activation_failed'
              : status === 'WAIT' ? 'provider_operator_action_required'
                : status === 'EXPIRED' || status === 'RETURNED' ? 'provider_order_not_active' : 'provider_status_unknown';
            await repository.markNeedsReview(operation.id, code);
            results.needsReview += 1;
          }
          continue;
        }

        if (!operation.credentialsCiphertext) {
          let credentials;
          let providerListId = null;
          if (operation.product === 'residential') {
            let accessList;
            if (operation.providerListId) {
              accessList = await provider.getV3ResidentialListCredentials(operation.providerOrderId, operation.providerListId);
            } else {
              const attemptedAt = await repository.markResidentialListAttempted(operation.id, now());
              const attemptAge = now() - Date.parse(attemptedAt);
              if (!Number.isFinite(attemptAge) || attemptAge >= 23 * 60 * 60_000) {
                await repository.markNeedsReview(operation.id, 'provider_idempotency_window_expired');
                results.needsReview += 1;
                continue;
              }
              accessList = await provider.createV3ResidentialList(operation.providerOrderId, {
                name: `Nimbus-${String(operation.id).slice(0, 8)}`,
                country: operation.country,
                rotation_period: operation.rotationPeriod || 60
              }, operation.providerListIdempotencyKey);
            }
            providerListId = operation.providerListId || providerOrderId(accessList);
            credentials = operation.providerListId ? extractResidentialCredential(accessList, operation.rotationPeriod, operation.country) : extractResidentialProxy(accessList);
          } else {
            const proxyRows = await provider.getV3StaticIspProxies(operation.providerOrderId);
            credentials = extractOneProxy(proxyRows);
          }
          const encryptedCredentials = await credentialVault.encrypt(credentials);
          if (!(encryptedCredentials instanceof Uint8Array) && typeof encryptedCredentials !== 'string') {
            throw new TypeError('Credential vault must return encrypted bytes or a serialized ciphertext.');
          }
          const providerExpiry = Date.parse(providerOrder?.expires_at || '');
          await repository.recordProvisioned({
            operationId: operation.id,
            provider: 'proxys.world',
            providerOrderId: operation.providerOrderId,
            providerListId,
            providerStatus: status,
            credentialsCiphertext: encryptedCredentials,
            expiresAt: Number.isFinite(providerExpiry) ? providerExpiry : now() + operation.termDays * 24 * 60 * 60_000
          });
        }
        const capture = await billing.capture({ authorizationId: operation.paymentAuthorizationId, idempotencyKey: operation.id });
        await repository.markActive(operation.id, {
          authorizationId: operation.paymentAuthorizationId,
          paymentId: String(capture?.id || operation.paymentAuthorizationId),
          activatedAt: now()
        });
        results.activated += 1;
      } catch (error) {
        const retryable = AMBIGUOUS_PROVIDER_ERRORS.has(error?.code) || [429, 500, 502, 503, 504].includes(Number(error?.status));
        if (retryable) {
          // Leave the short lease in place to back off before trying again.
          results.retryLater += 1;
        } else {
          await repository.markNeedsReview(operation.id, 'reconciliation_failed');
          results.needsReview += 1;
        }
      }
    }
    return results;
  }

  return Object.freeze({ getCatalog, createQuote, purchase, listOrders, getOrderCredentials, reconcileProvisioningBatch });
}

function route(action) {
  return async (req, res) => {
    try { res.json(await action(req)); }
    catch (error) {
      const known = error instanceof ProxyCommerceError;
      const status = known ? error.status : 500;
      const code = known ? error.code : 'internal_error';
      const message = known ? error.message : 'Nimbus could not complete the request.';
      res.status(status).json({ error: message, code });
    }
  };
}

/** Mount these routes on a hosted Express router with Nimbus account auth. */
export function registerProxyCommerceRoutes(router, { service, authenticate, rateLimit } = {}) {
  if (!router || !service || typeof authenticate !== 'function' || typeof rateLimit !== 'function') {
    throw new TypeError('An Express router, commerce service, authentication middleware, and rate limiter are required.');
  }
  router.get('/v1/proxy-catalog', authenticate, rateLimit, route(req => service.getCatalog({ userId: req.user?.id })));
  router.post('/v1/proxy-quotes', authenticate, rateLimit, route(req => service.createQuote({ ...req.body, userId: req.user?.id })));
  router.post('/v1/proxy-orders', authenticate, rateLimit, route(req => service.purchase({
    userId: req.user?.id,
    quoteId: req.body?.quoteId,
    idempotencyKey: req.get('Idempotency-Key')
  })));
  router.get('/v1/proxy-orders', authenticate, rateLimit, route(req => service.listOrders({ userId: req.user?.id })));
  router.get('/v1/proxy-orders/:id/credentials', authenticate, rateLimit, route(req => service.getOrderCredentials({ userId: req.user?.id, orderId: req.params.id })));
  return router;
}
