import Joi from 'joi';

const messageSchema = Joi.object({
  id: Joi.string().required(),
  role: Joi.string().valid('user', 'assistant').required(),
  content: Joi.alternatives().try(
    Joi.string().allow(''),
    Joi.array().items(Joi.object())
  ).optional(),
  attachments: Joi.array().items(Joi.object()).optional(),
  status: Joi.string().valid('complete', 'streaming', 'incomplete', 'error').optional(),
  timestamp: Joi.number().optional()
});

export const chatSchema = Joi.object({
  id: Joi.string().uuid().optional(),
  projectId: Joi.string().uuid().allow(null).optional(),
  profileId: Joi.string().uuid().allow(null).optional(),
  title: Joi.string().trim().max(200).default('Новый чат'),
  model: Joi.string().max(100).default('claude-sonnet-5-5'),
  permissionMode: Joi.string().valid('auto', 'manual', 'allow-all').default('auto'),
  messages: Joi.array().items(messageSchema).default([]),
  apiMessages: Joi.array().items(Joi.object()).default([]),
  remoteSessionId: Joi.string().uuid().allow(null).optional(),
  updatedAt: Joi.number().optional(),
  createdAt: Joi.number().optional()
});

export const chatUpdateSchema = chatSchema.keys({
  id: Joi.string().uuid().required()
});
