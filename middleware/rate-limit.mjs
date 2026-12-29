import { rateLimit } from 'express-rate-limit';
import { logger } from '../config/logger.mjs';

// Rate limiter for internal endpoints - 5 requests per minute
export const internalRateLimit = rateLimit({
  windowMs: 60_000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logger.warn('[Security] Internal rate limit exceeded', {
      path: req.path,
      ip: req.ip || req.socket.remoteAddress
    });
    res.status(429).json({ error: 'Too many requests to internal endpoint. Please try again later.' });
  }
});

// Rate limiter for chat/project endpoints - 20 requests per minute
export const chatRateLimit = rateLimit({
  windowMs: 60_000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logger.warn('[Security] Chat/project rate limit exceeded', {
      path: req.path,
      ip: req.ip || req.socket.remoteAddress
    });
    res.status(429).json({ error: 'Too many requests. Please try again later.' });
  }
});

// Rate limiter for public endpoints - 100 requests per minute
export const publicRateLimit = rateLimit({
  windowMs: 60_000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logger.warn('[Security] Public rate limit exceeded', {
      path: req.path,
      ip: req.ip || req.socket.remoteAddress
    });
    res.status(429).json({ error: 'Too many requests. Please try again later.' });
  }
});
