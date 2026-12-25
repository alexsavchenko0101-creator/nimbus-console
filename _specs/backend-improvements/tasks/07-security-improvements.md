# 07: Security Improvements

**Статус:** done

**Блокируется:** 01, 03

**Закрывает критерии:** К6, К7, К14 (частично)

## Что построить

HMAC signature для cached user data проверяется строго при использовании fallback в /api/internal/nimbus-session. Dev порты (5173) включаются в allowedOrigins только при NODE_ENV=development. Все security события логируются с уровнем warn/error: unauthorized origin attempts в guardLocal, rate limit violations, path traversal attempts в resolveProjectFile, invalid control tokens в internal endpoints.

## Критерии приёмки

- [x] В /api/internal/nimbus-session при использовании cachedUser вызывается verifyUserSignature для проверки HMAC
- [x] Если signature проверка не прошла, cachedUser отклоняется и логируется warning
- [x] allowedOrigins настроен условно: dev порты (5173) добавляются только при process.env.NODE_ENV === 'development'
- [x] guardLocal middleware логирует unauthorized origin attempts через logger.warn с origin, host, ip
- [x] resolveProjectFile логирует path traversal attempts через logger.warn с path, projectId
- [x] /api/internal/* эндпоинты логируют invalid control token attempts через logger.warn с ip, endpoint
- [x] Rate limit violations логируются через logger.warn (уже покрыто в таске 06)
- [x] Failed auth attempts (401 responses) логируются через logger.warn с endpoint, ip
- [x] Все security логи включают timestamp автоматически через Winston format
- [x] В production режиме dev порты отсутствуют в allowedOrigins полностью
