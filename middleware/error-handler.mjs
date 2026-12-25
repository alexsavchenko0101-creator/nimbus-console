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

// Centralized error handler middleware
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  // Log error with context
  logger.error('Unhandled error', {
    error: err.message,
    stack: !isProduction ? err.stack : undefined,
    path: req.path,
    method: req.method,
    status: err.status || 500
  });

  // Send JSON response
  res.status(err.status || 500).json({
    error: err.message || 'Internal server error',
    ...((!isProduction && err.stack) && { stack: err.stack })
  });
}
