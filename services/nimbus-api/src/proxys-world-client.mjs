const V2_BASE = 'https://proxys.world/api/v2';
const V3_BASE = 'https://proxys.world/api/v3-beta';
const DEFAULT_TIMEOUT_MS = 15_000;

export class ProxysWorldApiError extends Error {
  constructor(message, { status = 0, code = 'provider_error' } = {}) {
    super(message);
    this.name = 'ProxysWorldApiError';
    this.status = status;
    this.code = code;
  }
}

function requiredKey(value, name) {
  if (typeof value !== 'string' || !value.trim() || value.length > 4096 || /[\0\r\n]/.test(value)) {
    throw new TypeError(`${name} is required.`);
  }
  return value.trim();
}

function positiveInt(value, name, max = 100) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1 || number > max) throw new TypeError(`${name} is invalid.`);
  return number;
}

function v2OrderArgs(input) {
  const service = positiveInt(input?.service, 'service');
  const count = positiveInt(input?.count, 'count', 1);
  const country = requiredKey(input?.country, 'country');
  const period = positiveInt(input?.period, 'period', 365);
  return { service, count, country, period };
}

function v3OrderArgs(input) {
  const count = positiveInt(input?.count, 'count', 1);
  const country = requiredKey(input?.country, 'country');
  const period = positiveInt(input?.period, 'period', 90);
  if (![30, 60, 90].includes(period)) throw new TypeError('period must be 30, 60, or 90 days.');
  const body = { count, country, period };
  if (input?.coupon) body.coupon = requiredKey(input.coupon, 'coupon').slice(0, 50);
  return body;
}

function v3ResidentialOrderArgs(input) {
  const traffic = positiveInt(input?.traffic, 'traffic', 1_000_000);
  const period = positiveInt(input?.period, 'period', 90);
  if (![30, 60, 90].includes(period)) throw new TypeError('period must be 30, 60, or 90 days.');
  const body = { traffic, period };
  if (input?.coupon) body.coupon = requiredKey(input.coupon, 'coupon').slice(0, 255);
  return body;
}

function v3ResidentialListArgs(input) {
  if (!input || typeof input !== 'object') throw new TypeError('An access list is required.');
  const name = requiredKey(input.name, 'name');
  if (name.length > 255) throw new TypeError('Access list name is too long.');
  const rotationPeriod = Number(input.rotation_period ?? 5);
  if (!Number.isInteger(rotationPeriod) || rotationPeriod < 1 || rotationPeriod > 60) throw new TypeError('rotation_period must be from 1 to 60 minutes.');
  const body = { name, rotation_period: rotationPeriod };
  for (const field of ['country', 'region', 'city', 'isp']) {
    const value = input[field];
    if (value === undefined || value === null || value === '') continue;
    if (typeof value !== 'string' || value.length > 255 || /[\0\r\n]/.test(value)) throw new TypeError(`${field} is invalid.`);
    body[field] = value;
  }
  if (body.country && !/^[A-Za-z]{2}$/.test(body.country)) throw new TypeError('country must be an ISO alpha-2 code.');
  return body;
}

function queryString(values) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) if (value !== undefined && value !== null && value !== '') query.set(key, String(value));
  const serialized = query.toString();
  return serialized ? `?${serialized}` : '';
}

async function request(path, { base, fetchImpl, timeoutMs, method = 'GET', key, body, headers = {} }) {
  const url = new URL(`${base}/${String(path).replace(/^\/+/, '')}`);
  const requestHeaders = { Accept: 'application/json', ...headers };
  if (key) requestHeaders.Authorization = `Bearer ${requiredKey(key, 'API key')}`;
  if (body !== undefined) requestHeaders['Content-Type'] = 'application/json';

  let response;
  try {
    response = await fetchImpl(url, {
      method,
      headers: requestHeaders,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    throw new ProxysWorldApiError(
      timedOut ? 'proxys.world did not respond in time.' : 'Could not connect to proxys.world.',
      { code: timedOut ? 'provider_timeout' : 'provider_unreachable' }
    );
  }

  let data = null;
  try { data = await response.json(); } catch { /* The response body may be empty or non-JSON. */ }
  if (!response.ok || data?.success === false) {
    throw new ProxysWorldApiError(`proxys.world request failed (${response.status}).`, {
      status: response.status,
      code: response.status === 401 ? 'provider_unauthorized' : 'provider_error'
    });
  }
  return data;
}

function idempotencyKey(value) {
  const key = requiredKey(value, 'idempotencyKey');
  if (key.length > 64) throw new TypeError('idempotencyKey must be 64 characters or fewer.');
  return key;
}

function orderId(value) {
  return positiveInt(value, 'orderId', Number.MAX_SAFE_INTEGER);
}

/** Server-side proxys.world API adapter. Never import this module into the Electron renderer. */
export function createProxysWorldClient({ v2Key, v3Key, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  if (typeof fetchImpl !== 'function') throw new TypeError('A Fetch-compatible implementation is required.');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 60_000) throw new TypeError('timeoutMs is invalid.');

  const callV2 = (path, options = {}) => request(path, {
    base: V2_BASE, fetchImpl, timeoutMs, ...options
  });
  const callV3 = (path, options = {}) => request(path, {
    base: V3_BASE, fetchImpl, timeoutMs, key: requiredKey(v3Key, 'v3 API key'), ...options
  });

  return Object.freeze({
    // Public product catalog. This does not spend the provider balance.
    async getV2Catalog() {
      const result = await callV2('/services?tariff=1&description=1');
      return result?.data ?? [];
    },

    async getV2Balance() {
      const key = requiredKey(v2Key, 'v2 API key');
      const query = new URLSearchParams({ key });
      const result = await callV2(`/balance?${query}`);
      return result?.data ?? result;
    },

    async getV2Price(input) {
      const args = v2OrderArgs(input);
      const query = new URLSearchParams(Object.entries(args).map(([key, value]) => [key, String(value)]));
      const result = await callV2(`/price?${query}`);
      return result?.data ?? result;
    },

    async getV2Order(providerOrderId) {
      const key = requiredKey(v2Key, 'v2 API key');
      const wantedId = String(orderId(providerOrderId));
      const query = new URLSearchParams({ key });
      const result = await callV2(`/ip?${query}`);
      const orders = Array.isArray(result?.data) ? result.data : result?.data ? [result.data] : [];
      return orders.find(order => String(order?.order_id) === wantedId) ?? null;
    },

    // This charges the shared provider account. Call only from an authenticated,
    // payment-authorized Nimbus backend workflow after persisting an operation ID.
    async buyV2(input) {
      const key = requiredKey(v2Key, 'v2 API key');
      const args = v2OrderArgs(input);
      const result = await callV2('/buy', { method: 'POST', body: { key, ...args } });
      const data = result?.data ?? result;
      if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
      const order = { ...data };
      delete order.key;
      return order;
    },

    async getV3Balance() {
      const result = await callV3('/balance');
      return result?.data ?? result;
    },

    async getV3StaticIspCountries() {
      const result = await callV3('/isp-static/countries');
      return result?.data ?? result;
    },

    async getV3StaticIspTariffs() {
      const result = await callV3('/isp-static/tariffs');
      return result?.data ?? result;
    },

    async quoteV3StaticIsp(input) {
      const body = v3OrderArgs(input);
      const result = await callV3('/isp-static/price', { method: 'POST', body });
      return result?.data ?? result;
    },

    // v3 supports Idempotency-Key for paid orders; pass the persisted Nimbus
    // purchase operation ID to prevent a duplicate charge after network timeout.
    async buyV3StaticIsp(input, operationId) {
      const body = v3OrderArgs(input);
      const result = await callV3('/isp-static/orders', {
        method: 'POST',
        body,
        headers: { 'Idempotency-Key': idempotencyKey(operationId) }
      });
      return result?.data ?? result;
    },

    async getV3StaticIspOrder(value) {
      const result = await callV3(`/isp-static/orders/${orderId(value)}`);
      return result?.data ?? result;
    },

    async getV3StaticIspProxies(value) {
      const result = await callV3(`/isp-static/orders/${orderId(value)}/proxies`);
      return result?.data ?? result;
    },

    async getV3ResidentialTariffs() {
      const result = await callV3('/residential/tariffs');
      return result?.data ?? result;
    },

    async getV3ResidentialCountries() {
      const result = await callV3('/residential/countries');
      return result?.data ?? result;
    },

    async getV3ResidentialRegions(country) {
      const args = { country: requiredKey(country, 'country') };
      if (!/^[A-Za-z]{2}$/.test(args.country)) throw new TypeError('country must be an ISO alpha-2 code.');
      const result = await callV3(`/residential/regions${queryString(args)}`);
      return result?.data ?? result;
    },

    async getV3ResidentialCities({ country, region } = {}) {
      const args = { country: requiredKey(country, 'country'), region };
      if (!/^[A-Za-z]{2}$/.test(args.country)) throw new TypeError('country must be an ISO alpha-2 code.');
      const result = await callV3(`/residential/cities${queryString(args)}`);
      return result?.data ?? result;
    },

    async getV3ResidentialIsps({ country, region, city } = {}) {
      const args = { country: requiredKey(country, 'country'), region, city: requiredKey(city, 'city') };
      if (!/^[A-Za-z]{2}$/.test(args.country)) throw new TypeError('country must be an ISO alpha-2 code.');
      const result = await callV3(`/residential/isps${queryString(args)}`);
      return result?.data ?? result;
    },

    async quoteV3Residential(input) {
      const body = v3ResidentialOrderArgs(input);
      const result = await callV3('/residential/price', { method: 'POST', body });
      return result?.data ?? result;
    },

    async buyV3Residential(input, operationId) {
      const body = v3ResidentialOrderArgs(input);
      const result = await callV3('/residential/orders', {
        method: 'POST',
        body,
        headers: { 'Idempotency-Key': idempotencyKey(operationId) }
      });
      return result?.data ?? result;
    },

    async getV3ResidentialOrder(value) {
      const result = await callV3(`/residential/orders/${orderId(value)}`);
      return result?.data ?? result;
    },

    async getV3ResidentialLists(value) {
      const result = await callV3(`/residential/orders/${orderId(value)}/lists`);
      return result?.data ?? result;
    },

    async createV3ResidentialList(providerOrderId, input, operationId) {
      const body = v3ResidentialListArgs(input);
      const result = await callV3(`/residential/orders/${orderId(providerOrderId)}/lists`, {
        method: 'POST',
        body,
        headers: { 'Idempotency-Key': idempotencyKey(operationId) }
      });
      return result?.data ?? result;
    },

    async getV3ResidentialListCredentials(providerOrderId, listId) {
      const result = await callV3(`/residential/orders/${orderId(providerOrderId)}/lists/${orderId(listId)}/credentials`);
      return result?.data ?? result;
    },

    async getV3ResidentialTraffic(providerOrderId) {
      const result = await callV3(`/residential/orders/${orderId(providerOrderId)}/traffic`);
      return result?.data ?? result;
    }
  });
}
