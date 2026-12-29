import Joi from 'joi';

export const projectSchema = Joi.object({
  id: Joi.string().uuid().optional(),
  name: Joi.string().trim().min(1).max(80).required()
    .messages({
      'string.empty': 'Give this project a name',
      'string.max': 'Project name must be under 80 characters'
    }),
  mode: Joi.string().valid('local', 'remote').required(),
  path: Joi.string().trim().min(1).max(1024).required()
    .messages({
      'string.empty': 'Choose a project path'
    }),
  serverId: Joi.string().uuid().allow('').optional()
}).custom((value, helpers) => {
  // Custom validation for mode-specific requirements
  if (value.mode === 'local') {
    if (!value.path.startsWith('/')) {
      return helpers.error('any.invalid', { message: 'Local project path must be absolute' });
    }
  } else if (value.mode === 'remote') {
    if (!value.serverId) {
      return helpers.error('any.invalid', { message: 'Choose a saved server for this project' });
    }
    if (value.path !== '~' && !value.path.startsWith('/') && !value.path.startsWith('~/')) {
      return helpers.error('any.invalid', { message: 'Project path must be absolute, ~, or start with ~/' });
    }
  }
  return value;
});

export const projectUpdateSchema = projectSchema.keys({
  id: Joi.string().uuid().required()
});
