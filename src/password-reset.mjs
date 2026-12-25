export function isPasswordResetPath(pathname) {
  return typeof pathname === 'string' && pathname.replace(/\/$/, '') === '/reset-password';
}

export function getPasswordResetToken(locationHref) {
  try {
    const url = new URL(locationHref);
    if (!isPasswordResetPath(url.pathname)) return null;
    const token = url.searchParams.get('token');
    return token?.trim() || null;
  } catch {
    return null;
  }
}

async function postPasswordReset(path, payload, { apiBase, fetchImpl = globalThis.fetch } = {}) {
  if (typeof apiBase !== 'string' || !apiBase.trim()) throw new Error('Не удалось определить адрес Nimbus API.');
  if (typeof fetchImpl !== 'function') throw new Error('Запросы к Nimbus API недоступны.');
  const response = await fetchImpl(`${apiBase.replace(/\/$/, '')}/v1/auth/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `Nimbus API ответил с кодом ${response.status}.`);
  return result;
}

export function requestPasswordReset(email, options) {
  if (typeof email !== 'string' || !email.trim()) return Promise.reject(new Error('Укажите email.'));
  return postPasswordReset('forgot-password', { email: email.trim() }, options);
}

export function resetPassword(token, newPassword, options) {
  if (typeof token !== 'string' || !token.trim()) return Promise.reject(new Error('В ссылке нет токена восстановления.'));
  if (typeof newPassword !== 'string' || newPassword.length < 12) return Promise.reject(new Error('Пароль должен содержать минимум 12 символов.'));
  return postPasswordReset('reset-password', { token: token.trim(), newPassword }, options);
}

