/** Read the APINET account quota through its New API compatible usage endpoint. */
export function createApinetOwnerBalanceReader({ apiKey, apinetOrigin = 'https://apinet.cloud', rubPerUsd = 30, fetchImpl = fetch, cacheMs = 0 }) {
  if (typeof apiKey !== 'string' || !apiKey.trim()) throw new Error('APINET_API_KEY is required to read the owner balance.');
  const rate = Number(rubPerUsd);
  if (!Number.isFinite(rate) || rate <= 0 || rate > 100_000) throw new Error('APINET_RUB_PER_USD must be a positive exchange rate.');
  const base = String(apinetOrigin).replace(/\/+$/, '');
  let cached = null;

  return async function getApinetOwnerBalance({ fresh = false } = {}) {
    if (!fresh && cached && cached.until > Date.now()) return cached.value;

    let usageResponse;
    try {
      usageResponse = await fetchImpl(`${base}/api/usage/token/`, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(15_000)
      });
    } catch {
      throw new Error('Не удалось подключиться к APINET для проверки остатка.');
    }
    if (!usageResponse.ok) {
      await usageResponse.body?.cancel().catch(() => {});
      throw new Error('APINET не разрешил прочитать остаток ключа. Проверьте доступность API-ключа.');
    }
    const usagePayload = await usageResponse.json();
    if (usagePayload?.code !== true || !usagePayload?.data) {
      throw new Error('APINET не вернул данные баланса для API-ключа.');
    }

    const usage = usagePayload.data;
    if (!usage.user_quota || !Number.isFinite(Number(usage.user_quota.total_available))) {
      throw new Error('Для ключа APINET включите настройку «Allow querying user quota» — она разрешает Nimbus читать общий баланс аккаунта.');
    }

    let statusResponse;
    try { statusResponse = await fetchImpl(`${base}/api/status`, { signal: AbortSignal.timeout(15_000) }); }
    catch { throw new Error('Не удалось получить курс квоты APINET.'); }
    if (!statusResponse.ok) {
      await statusResponse.body?.cancel().catch(() => {});
      throw new Error('APINET не вернул курс квоты.');
    }
    const statusPayload = await statusResponse.json();
    const quotaPerUsd = Number(statusPayload?.data?.quota_per_unit);
    if (!Number.isFinite(quotaPerUsd) || quotaPerUsd <= 0) throw new Error('APINET вернул некорректный курс квоты.');

    let remainingQuota = Number(usage.user_quota.total_available);
    if (!usage.unlimited_quota) {
      const keyQuota = Number(usage.total_available);
      if (!Number.isFinite(keyQuota)) throw new Error('APINET вернул некорректный остаток ключа.');
      remainingQuota = Math.min(remainingQuota, keyQuota);
    }
    const balanceKopecks = Math.max(0, Math.floor((remainingQuota / quotaPerUsd) * rate * 100));
    const value = { currency: 'RUB', amountKopecks: balanceKopecks, source: 'apinet' };
    cached = { value, until: Date.now() + Math.max(0, cacheMs) };
    return value;
  };
}
