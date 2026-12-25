/**
 * Client-side error reporting utility
 * Sends anonymized error reports to the server
 */

// Anonymize error data by removing sensitive information
function anonymizeError(error, context = {}) {
  const anonymized = {
    message: error.message || 'Unknown error',
    type: error.name || 'Error',
    timestamp: new Date().toISOString(),
    userAgent: navigator.userAgent,
    url: window.location.pathname, // pathname only, no query params
    context: {}
  };

  // Add safe context fields (no PII)
  if (context.action) anonymized.context.action = context.action;
  if (context.component) anonymized.context.component = context.component;
  if (context.errorCode) anonymized.context.errorCode = context.errorCode;

  // Include stack trace in development only
  if (import.meta.env?.DEV && error.stack) {
    anonymized.stack = error.stack;
  }

  return anonymized;
}

// Send error report to server
export async function reportError(error, context = {}) {
  try {
    // Don't report in development unless explicitly enabled
    if (import.meta.env?.DEV && !import.meta.env?.VITE_ENABLE_ERROR_REPORTING) {
      console.warn('[Error Reporter] Skipping in development:', error);
      return false;
    }

    const anonymizedError = anonymizeError(error, context);

    const response = await fetch('/api/errors/report', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(anonymizedError)
    });

    if (!response.ok) {
      console.error('[Error Reporter] Failed to send report:', response.status);
      return false;
    }

    return true;
  } catch (reportingError) {
    // Never throw from error reporter to avoid infinite loops
    console.error('[Error Reporter] Failed to report error:', reportingError);
    return false;
  }
}

// Global error handler for unhandled errors
export function setupGlobalErrorHandler() {
  window.addEventListener('error', (event) => {
    reportError(event.error || new Error(event.message), {
      action: 'global_error',
      component: 'window'
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    reportError(event.reason || new Error('Unhandled promise rejection'), {
      action: 'unhandled_rejection',
      component: 'promise'
    });
  });
}

// Extract user-friendly error message and suggestion from API response
export function parseApiError(response) {
  try {
    if (response.error) {
      return {
        message: response.error,
        suggestion: response.suggestion || 'Попробуйте позже или обратитесь в поддержку.'
      };
    }
  } catch (e) {
    // Fallback
  }

  return {
    message: 'Произошла ошибка при выполнении запроса.',
    suggestion: 'Проверьте соединение и повторите попытку.'
  };
}
