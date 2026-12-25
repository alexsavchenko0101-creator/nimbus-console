import Joi from 'joi';

export const profileSchema = Joi.object({
  id: Joi.string().uuid().optional(),
  name: Joi.string().trim().min(1).max(48).required()
    .messages({
      'string.empty': 'Give this server a short name',
      'string.max': 'Server name must be under 48 characters'
    }),
  host: Joi.string().trim().min(1).max(255).required()
    .messages({
      'string.empty': 'Enter a valid server hostname or IP address'
    }),
  username: Joi.string().trim().min(1).max(64).pattern(/^[a-zA-Z0-9._-]+$/).required()
    .messages({
      'string.empty': 'Enter a valid SSH username',
      'string.pattern.base': 'Username must contain only letters, numbers, dots, underscores, and hyphens'
    }),
  port: Joi.number().integer().min(1).max(65535).default(22),
  identityFile: Joi.string().trim().max(500).allow('').optional(),
  remoteDirectory: Joi.string().trim().max(1024).default('~'),
  route: Joi.string().valid('direct', 'http', 'https', 'socks5', 'bastion').default('direct'),
  proxyHost: Joi.string().trim().max(255).allow('').optional(),
  proxyPort: Joi.number().integer().min(1).max(65535).default(1080),
  proxyUsername: Joi.string().trim().max(255).allow('').optional(),
  bastionUser: Joi.string().allow('').optional(),
  claudeProxy: Joi.string().allow('').optional(),
  claudeProxyUsername: Joi.string().allow('').optional(),
  claudeInstalled: Joi.boolean().optional(),
  claudeAuthenticated: Joi.boolean().optional(),
  claudeVersion: Joi.string().max(80).allow('').optional()
});

export const profileUpdateSchema = profileSchema.keys({
  id: Joi.string().uuid().required()
});
