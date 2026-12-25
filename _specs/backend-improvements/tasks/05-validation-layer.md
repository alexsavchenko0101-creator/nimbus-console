# 05: Validation Layer

**Статус:** done

**Блокируется:** 02

**Закрывает критерии:** К1

## Что построить

Joi schemas валидируют входные данные на всех эндпоинтах с req.body/query/params. Validation middleware выполняется до route handler, отклоняет невалидные запросы с HTTP 400 и детальными ошибками по полям. Существующие inline валидации (validateProfile, validateProject) переписаны через Joi schemas. Все эндпоинты защищены от невалидных данных на уровне схем.

## Критерии приёмки

- [x] `middleware/validation.mjs` создан с экспортируемыми функциями validateBody, validateQuery, validateParams
- [x] Validation middleware использует Joi для проверки данных с опцией abortEarly: false (показывает все ошибки сразу)
- [x] При ошибке валидации возвращается HTTP 400 с форматом: `{ error: "Validation failed", details: [{ field: "...", message: "..." }] }`
- [x] `schemas/profile-schema.mjs` создан с Joi схемой для профилей (name, host, username, port, identityFile, route, proxy fields)
- [x] `schemas/project-schema.mjs` создан с Joi схемой для проектов (name, path, mode, serverId)
- [x] `schemas/chat-schema.mjs` создан с Joi схемой для чатов (title, model, permissionMode, messages, apiMessages)
- [x] `schemas/nimbus-session-schema.mjs` создан с Joi схемой для /api/internal/nimbus-session (apiBase, accessToken, user)
- [x] POST/PUT эндпоинты для profiles используют validateBody(profileSchema)
- [x] POST/PUT эндпоинты для projects используют validateBody(projectSchema)
- [x] POST/PUT эндпоинты для chats используют validateBody(chatSchema)
- [x] Существующие inline валидации в validateProfile/validateProject заменены на Joi schemas
- [x] Validation errors логируются через logger.warn с контекстом запроса
