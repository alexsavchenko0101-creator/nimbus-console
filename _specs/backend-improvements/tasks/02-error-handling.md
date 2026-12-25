# 02: Error Handling

**Статус:** done

**Блокируется:** 01

**Закрывает критерии:** К2

## Что построить

Централизованный error handler middleware ловит все необработанные исключения, логирует их через Winston с полным контекстом (путь, метод, стек в dev режиме), возвращает клиенту унифицированный JSON ответ. Stack traces показываются только в development режиме, в production клиент получает только безопасное сообщение об ошибке. Custom error классы (ValidationError, UnauthorizedError, NotFoundError) содержат HTTP статус для правильного ответа.

## Критерии приёмки

- [x] `middleware/error-handler.mjs` экспортирует errorHandler middleware
- [x] Error handler логирует ошибки через logger.error с контекстом: message, stack (только dev), path, method
- [x] В production режиме stack trace не включается в JSON ответ клиенту
- [x] В development режиме stack trace включается в JSON ответ для отладки
- [x] Error handler возвращает унифицированный формат: `{ error: "message", stack?: "..." }`
- [x] Custom error классы созданы: ValidationError (400), UnauthorizedError (401), NotFoundError (404)
- [x] Error handler использует err.status || 500 для HTTP кода ответа
- [x] Error handler зарегистрирован в конце middleware цепочки: `app.use(errorHandler)`
- [x] Существующие try-catch блоки переписаны на использование next(error) для передачи ошибок в централизованный handler
- [x] При ошибке клиент получает корректный Content-Type: application/json
