import Joi from 'joi';

export const nimbusSessionSchema = Joi.object({
  apiBase: Joi.string().uri().required()
    .messages({
      'string.uri': 'Invalid API base URL',
      'any.required': 'API base URL is required'
    }),
  accessToken: Joi.string().trim().min(1).required()
    .messages({
      'string.empty': 'Access token is required'
    }),
  user: Joi.object({
    id: Joi.string().uuid().required(),
    email: Joi.string().email().required(),
    role: Joi.string().optional(),
    name: Joi.string().optional()
  }).required(),
  signature: Joi.string().optional(),
  controlToken: Joi.string().optional()
});
