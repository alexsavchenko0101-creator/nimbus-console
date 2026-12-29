# 01: Logging Infrastructure

**Статус:** done

**Блокируется:** ничем (можно брать сразу)

**Закрывает критерии:** К4, К14 (частично)

## Что построить

Structured logging система на базе Winston с автоматической ротацией логов. Все критичные события (запуск сервера, старт/стоп сессий, ошибки, security события) логируются с timestamp, уровнем и структурированным контекстом. Логи ротируются ежедневно, хранятся 14 дней. В development режиме — читаемый вывод в консоль с цветами, в production — JSON для парсинга.

## Критерии приёмки

- [x] Winston logger настроен с уровнями info/warn/error
- [x] DailyRotateFile transport создаёт файлы `logs/app-%DATE%.log` и `logs/error-%DATE%.log`
- [x] Логи хранятся максимум 14 дней (maxFiles: '14d')
- [x] В development режиме логи выводятся в консоль с colorize + simple формат
- [x] В production режиме логи выводятся в JSON формате с timestamp
- [x] Все `console.log/warn/error` в server.mjs заменены на `logger.info/warn/error`
- [x] Security события логируются с warn/error уровнем: unauthorized origin attempts, rate limit violations, invalid control tokens
- [x] Логи включают структурированный контекст: chatId, userId, ip, endpoint, path, method где применимо
- [x] `config/logger.mjs` экспортирует настроенный logger instance
- [x] Директория `logs/` добавлена в .gitignore
