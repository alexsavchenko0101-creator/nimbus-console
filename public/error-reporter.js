// Reports only allowlisted technical fields. Chat text, URLs and account data stay local.
const CODES = /^[A-Z0-9_-]{1,64}$/;

export async function reportError(details = {}) {
  const code = typeof details.code === 'string' && CODES.test(details.code) ? details.code : 'UNKNOWN';
  const status = Number.isInteger(details.status) && details.status >= 100 && details.status <= 599 ? details.status : null;
  const method = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'WEBSOCKET'].includes(details.method) ? details.method : 'UNKNOWN';
  const version = typeof details.version === 'string' && /^\d+\.\d+\.\d+$/.test(details.version) ? details.version : 'unknown';
  const response = await fetch('/api/error-reports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, status, method, path: 'unknown', version })
  });
  return response.ok;
}

/**
 * Parse API error response and extract user-friendly message and recovery suggestion
 * @param {Object} response - API response object or error data
 * @returns {Object} Object with message and suggestion properties
 */
export function parseApiError(response) {
  if (!response) {
    return {
      message: 'Произошла неизвестная ошибка.',
      suggestion: 'Попробуйте повторить действие. Если ошибка останется, отправьте обезличенный отчёт.'
    };
  }

  const message = response.error || response.message || 'Произошла неизвестная ошибка.';
  const suggestion = response.suggestion || 'Попробуйте повторить действие.';

  return { message, suggestion };
}

/**
 * Setup global error handlers for unhandled errors and promise rejections
 * Automatically reports errors in production environment
 */
export function setupGlobalErrorHandler() {
  // Check if error reporting is enabled
  const isProduction = window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1';
  const explicitlyEnabled = window.VITE_ENABLE_ERROR_REPORTING === 'true';
  const shouldReport = isProduction || explicitlyEnabled;

  // Global error handler
  window.addEventListener('error', (event) => {
    console.error('Uncaught error:', event.error);

    if (shouldReport) {
      reportError({
        code: 'UNCAUGHT_ERROR',
        status: null,
        method: 'UNKNOWN',
        version: document.querySelector('meta[name="app-version"]')?.content || 'unknown'
      }).catch(err => {
        console.error('Failed to report error:', err);
      });
    }
  });

  // Unhandled promise rejection handler
  window.addEventListener('unhandledrejection', (event) => {
    console.error('Unhandled promise rejection:', event.reason);

    if (shouldReport) {
      reportError({
        code: 'UNHANDLED_REJECTION',
        status: null,
        method: 'UNKNOWN',
        version: document.querySelector('meta[name="app-version"]')?.content || 'unknown'
      }).catch(err => {
        console.error('Failed to report error:', err);
      });
    }
  });

  if (shouldReport) {
    console.log('[Error Reporter] Global error handlers initialized (reporting enabled)');
  } else {
    console.log('[Error Reporter] Global error handlers initialized (reporting disabled in development)');
  }
}

// Auto-initialize global error handlers
if (typeof window !== 'undefined') {
  setupGlobalErrorHandler();
}
