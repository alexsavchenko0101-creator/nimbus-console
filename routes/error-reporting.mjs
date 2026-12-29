import { Router } from 'express';
import { logger } from '../config/logger.mjs';

const router = Router();

// Error reporting endpoint
router.post('/api/errors/report', (req, res) => {
  try {
    const { message, type, timestamp, userAgent, url, context, stack } = req.body;

    // Validate required fields
    if (!message || !type || !timestamp) {
      return res.status(400).json({ 
        error: 'Missing required fields',
        suggestion: 'Проверьте правильность заполнения всех обязательных полей.'
      });
    }

    // Log the anonymized error report
    logger.error('Client error report', {
      message,
      type,
      timestamp,
      userAgent: userAgent || 'unknown',
      url: url || 'unknown',
      context: context || {},
      stack: stack || undefined,
      reportedAt: new Date().toISOString()
    });

    res.json({ success: true });
  } catch (error) {
    logger.error('Failed to process error report', { error: error.message });
    res.status(500).json({ 
      error: 'Failed to process error report',
      suggestion: 'Попробуйте позже или обратитесь в поддержку.'
    });
  }
});

export default router;
