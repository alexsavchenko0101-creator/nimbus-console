import { logger } from '../config/logger.mjs';

// Validation middleware factory
export function validateBody(schema) {
  return (req, res, next) => {
    const { error, value } = schema.required().validate(req.body, { abortEarly: false });
    if (error) {
      logger.warn('Validation failed', {
        path: req.path,
        method: req.method,
        errors: error.details.map(d => ({ field: d.path.join('.'), message: d.message }))
      });
      return res.status(400).json({
        error: 'Validation failed',
        details: error.details.map(d => ({ field: d.path.join('.'), message: d.message }))
      });
    }
    req.body = value;
    next();
  };
}

export function validateQuery(schema) {
  return (req, res, next) => {
    const { error, value } = schema.validate(req.query, { abortEarly: false });
    if (error) {
      logger.warn('Query validation failed', {
        path: req.path,
        method: req.method,
        errors: error.details.map(d => ({ field: d.path.join('.'), message: d.message }))
      });
      return res.status(400).json({
        error: 'Validation failed',
        details: error.details.map(d => ({ field: d.path.join('.'), message: d.message }))
      });
    }
    // Express 5 exposes query via a getter on the request prototype.
    Object.defineProperty(req, 'query', { configurable: true, enumerable: true, writable: true, value });
    next();
  };
}

export function validateParams(schema) {
  return (req, res, next) => {
    const { error, value } = schema.validate(req.params, { abortEarly: false });
    if (error) {
      logger.warn('Params validation failed', {
        path: req.path,
        method: req.method,
        errors: error.details.map(d => ({ field: d.path.join('.'), message: d.message }))
      });
      return res.status(400).json({
        error: 'Validation failed',
        details: error.details.map(d => ({ field: d.path.join('.'), message: d.message }))
      });
    }
    req.params = value;
    next();
  };
}
