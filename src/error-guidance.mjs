const guidanceByCode = {
  NIMBUS_CONNECTION_OUTCOME_UNKNOWN: 'Проверьте баланс и историю операций перед повтором запроса.',
  VALIDATION_ERROR: 'Проверьте заполненные поля и попробуйте ещё раз.',
  UNAUTHORIZED: 'Войдите в Nimbus снова и повторите действие.',
  NOT_FOUND: 'Обновите данные и проверьте, что объект ещё существует.'
};

const guidanceByStatus = {
  400: 'Проверьте введённые данные и исправьте поля с ошибками.',
  401: 'Войдите в аккаунт Nimbus снова.',
  403: 'Проверьте права доступа и выбранный проект.',
  404: 'Обновите данные и проверьте, что объект ещё существует.',
  409: 'Обновите данные и повторите действие.',
  413: 'Уменьшите размер запроса или файла и попробуйте снова.',
  429: 'Подождите немного и повторите действие.',
  500: 'Повторите действие. Если ошибка останется, отправьте обезличенный отчёт.',
  502: 'Проверьте подключение к Nimbus или серверу и повторите действие.',
  503: 'Сервис временно недоступен. Подождите и повторите действие.',
  504: 'Проверьте соединение и попробуйте ещё раз через минуту.'
};

export function getRecoverySuggestion({ code, status, message = '' } = {}) {
  if (code && guidanceByCode[code]) return guidanceByCode[code];
  if (status && guidanceByStatus[status]) return guidanceByStatus[status];
  if (/balance|billing|оплат|баланс/i.test(message)) return 'Проверьте баланс и историю операций перед повтором запроса.';
  if (/connect|network|connection|соедин|подключ/i.test(message)) return 'Проверьте подключение к сети и доступность выбранного сервера.';
  return 'Попробуйте повторить действие. Если ошибка останется, отправьте обезличенный отчёт.';
}

export function getErrorStatus({ upstreamStatus, httpStatus } = {}) {
  return Number.isInteger(upstreamStatus) ? upstreamStatus : Number.isInteger(httpStatus) ? httpStatus : null;
}

export function sanitizeErrorReport({ code, status, method, path, version } = {}) {
  const safeCode = typeof code === 'string' && /^[A-Z0-9_-]{1,64}$/.test(code) ? code : 'UNKNOWN';
  const safeStatus = Number.isInteger(status) && status >= 100 && status <= 599 ? status : null;
  const safeMethod = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'WEBSOCKET'].includes(method) ? method : 'UNKNOWN';
  // Paths can contain user, project, chat, or other resource identifiers. Keep
  // them out of telemetry until the app has an explicit static route allowlist.
  const safePath = 'unknown';
  const safeVersion = typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version) ? version : 'unknown';
  return { code: safeCode, status: safeStatus, method: safeMethod, path: safePath, version: safeVersion };
}

export async function sendAnonymizedErrorReport(details, version, post) {
  const report = sanitizeErrorReport({ ...details, version });
  await post('/api/error-reports', report);
}
