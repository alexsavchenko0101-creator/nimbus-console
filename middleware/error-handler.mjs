import { logger } from '../config/logger.mjs';

const isProduction = process.env.NODE_ENV === 'production';

// Custom error classes with HTTP status codes
export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
    this.status = 400;
  }
}

export class UnauthorizedError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UnauthorizedError';
    this.status = 401;
  }
}

export class NotFoundError extends Error {
  constructor(message) {
    super(message);
    this.name = 'NotFoundError';
    this.status = 404;
  }
}

// Recovery suggestions mapping by error type and status code
const recoverySuggestions = {
  400: 'Проверьте правильность введённых данных и повторите попытку.',
  401: 'Войдите в систему заново или проверьте токен доступа.',
  403: 'У вас недостаточно прав для выполнения этой операции.',
  404: 'Запрашиваемый ресурс не найден. Проверьте правильность URL.',
  409: 'Конфликт данных. Обновите страницу и повторите попытку.',
  422: 'Некорректные данные. Проверьте правильность заполнения полей.',
  429: 'Превышен лимит запросов. Подождите немного и повторите попытку.',
  500: 'Внутренняя ошибка сервера. Попробуйте позже или обратитесь в поддержку.',
  502: 'Сервис временно недоступен. Попробуйте позже.',
  503: 'Сервис на обслуживании. Попробуйте позже.',
  504: 'Превышено время ожидания ответа. Проверьте соединение и повторите попытку.'
};

// Get recovery suggestion for error
function getRecoverySuggestion(status, errorType) {
  // Special cases by error type
  if (errorType === 'ValidationError') {
    return 'Проверьте правильность заполнения всех обязательных полей.';
  }
  if (errorType === 'UnauthorizedError') {
    return 'Войдите в систему заново.';
  }
  if (errorType === 'NotFoundError') {
    return 'Запрашиваемый ресурс не найден. Вернитесь на главную страницу.';
  }

  // Default by status code
  return recoverySuggestions[status] || 'Попробуйте обновить страницу или обратитесь в поддержку.';
}

// Centralized error handler middleware
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  
  const status = err.status || 500;
  const errorType = err.name || 'Error';
  
  // Log error with context
  logger.error('Unhandled error', {
    error: err.message,
    stack: !isProduction ? err.stack : undefined,
    path: req.path,
    method: req.method,
    status,
    type: errorType
  });

  // Build response with recovery suggestion
  const response = {
    error: err.message || 'Internal server error',
    suggestion: getRecoverySuggestion(status, errorType)
  };

  // Add stack trace in development
  if (!isProduction && err.stack) {
    response.stack = err.stack;
  }

  res.status(status).json(response);
}
