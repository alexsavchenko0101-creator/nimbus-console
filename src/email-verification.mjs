const verificationRequests = new Map();

export function getEmailVerificationToken(locationHref) {
  try {
    const url = new URL(locationHref);
    if (url.pathname.replace(/\/$/, '') !== '/verify-email') return null;
    const token = url.searchParams.get('token');
    return token?.trim() || null;
  } catch {
    return null;
  }
}

export function isEmailVerificationPath(pathname) {
  return typeof pathname === 'string' && pathname.replace(/\/$/, '') === '/verify-email';
}

export async function verifyEmailToken(token, { apiBase, fetchImpl = globalThis.fetch } = {}) {
  if (typeof token !== 'string' || !token.trim()) throw new Error('В ссылке нет токена подтверждения.');
  if (typeof apiBase !== 'string' || !apiBase.trim()) throw new Error('Не удалось определить адрес Nimbus API.');
  if (typeof fetchImpl !== 'function') throw new Error('Запросы к Nimbus API недоступны.');

  const response = await fetchImpl(`${apiBase.replace(/\/$/, '')}/v1/auth/verify-email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ token: token.trim() })
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `Nimbus API ответил с кодом ${response.status}.`);
  return payload;
}

export function verifyEmailTokenOnce(token, options) {
  if (typeof token !== 'string' || !token.trim()) return verifyEmailToken(token, options);
  const key = token.trim();
  const existing = verificationRequests.get(key);
  if (existing) return existing;

  const request = verifyEmailToken(key, options).finally(() => {
    if (verificationRequests.get(key) === request) verificationRequests.delete(key);
  });
  verificationRequests.set(key, request);
  return request;
}
