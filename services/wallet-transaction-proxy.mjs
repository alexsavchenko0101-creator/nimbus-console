export function createTransactionHistoryProxy(getCredentials, fetchImpl = globalThis.fetch) {
  return async (req, res) => {
    const { base, token } = getCredentials();
    if (!base || !token) return res.status(401).json({ error: 'Войдите в аккаунт Nimbus.' });
    const query = new URLSearchParams();
    for (const key of ['limit', 'offset', 'snapshotId', 'beforeId']) {
      if (typeof req.query[key] === 'string') query.set(key, req.query[key]);
    }
    try {
      const response = await fetchImpl(`${base}/v1/account/transactions?${query}`, {
        headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000)
      });
      const payload = await response.json().catch(() => ({}));
      res.setHeader('Cache-Control', 'no-store');
      return res.status(response.status).json(payload);
    } catch {
      return res.status(502).json({ error: 'Не удалось загрузить историю операций.' });
    }
  };
}
