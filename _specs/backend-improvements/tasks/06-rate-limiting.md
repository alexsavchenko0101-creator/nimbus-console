# 06: Rate Limiting

**Статус:** done

**Блокируется:** 01

**Закрывает критерии:** К5

## Что построить

Express-rate-limit защищает все уровни API от DoS атак. Internal endpoints (/api/internal/*) ограничены 5 запросами в минуту, chat/project endpoints — 20 запросами в минуту, публичные endpoints — 100 запросами в минуту. При превышении лимита клиент получает HTTP 429 с сообщением об ошибке. Существующий custom rate limiting код (строки 145-177) удалён, используется библиотека.

## Критерии приёмки

- [x] `middleware/rate-limit.mjs` создан с экспортируемыми limiters
- [x] internalRateLimit настроен: windowMs 60_000, max 5, стандартное сообщение об ошибке
- [x] chatRateLimit настроен: windowMs 60_000, max 20, стандартное сообщение об ошибке
- [x] publicRateLimit настроен: windowMs 60_000, max 100, стандартное сообщение об ошибке
- [x] /api/internal/* эндпоинты защищены internalRateLimit
- [x] /api/chats*, /api/projects* эндпоинты защищены chatRateLimit
- [x] Публичные эндпоинты (/api/health, /api/gateway/*) защищены publicRateLimit
- [x] Существующий custom rate limiting код (internalEndpointAttempts Map, checkInternalRateLimit middleware, cleanup interval) удалён из server.mjs
- [x] При превышении лимита клиент получает HTTP 429 с JSON: `{ error: "Too many requests..." }`
- [x] Rate limit violations логируются через logger.warn с ip, endpoint, timestamp
- [x] Rate limit middleware применяется после guardLocal, но до route handler
