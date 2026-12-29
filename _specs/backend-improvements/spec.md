# Backend Improvements — Production-Ready Infrastructure

## Постановка проблемы

Текущий backend Nimbus Console работает, но не готов к production нагрузке и долгосрочной поддержке:
- Отсутствует валидация входных данных на уровне схем
- Ошибки обрабатываются локально, нет централизованного error handling
- Нет системы тестирования — изменения проверяются только вручную
- Логирование через console.log — невозможно фильтровать, ротировать или агрегировать
- Rate limiting есть только для internal эндпоинтов, остальные уязвимы к DoS
- Бизнес-логика размазана по route handlers — сложно тестировать и переиспользовать
- Нет автоматической проверки качества кода перед коммитом
- API документация отсутствует — новому разработчику нужно читать весь server.mjs
- Нет Docker окружения — каждый разработчик настраивает окружение вручную
- Отсутствует CI/CD — тесты не запускаются автоматически на PR
- Health check endpoint примитивный — не показывает состояние зависимостей

## Решение

Довести backend до production-ready состояния через системный подход:
1. **Validation layer** — валидация всех входящих данных по схемам
2. **Testing infrastructure** — comprehensive test suite с высоким покрытием
3. **Logging system** — structured logs с rotation и уровнями
4. **Rate limiting** — защита всех публичных и критичных эндпоинтов
5. **Service layer** — отделение бизнес-логики от HTTP слоя
6. **Code quality tools** — линтер, форматтер, pre-commit hooks
7. **API documentation** — интерактивная OpenAPI документация
8. **Docker infrastructure** — контейнеризация для dev и production
9. **CI/CD pipeline** — автоматический запуск тестов и проверок
10. **Monitoring** — health checks и structured error logging

## Как выглядит готовое

Разработчик клонирует репозиторий и выполняет:

```bash
npm install
npm test                    # Все тесты проходят, покрытие >80%
npm run lint                # ESLint проверяет код
npm run format              # Prettier форматирует файлы
docker-compose up           # Поднимается полное окружение
```

Открывает http://localhost:4178/api/docs — видит интерактивную Swagger документацию со всеми эндпоинтами, схемами запросов/ответов, примерами.

Делает изменение в коде, коммитит — git hook автоматически запускает линтер и тесты. Если что-то не проходит — коммит блокируется.

Создаёт PR — GitHub Actions автоматически запускает тесты, линтер и security checks. Если всё зелёное — готово к review.

В production приложение логирует в structured формате:
```json
{"level":"info","message":"Chat session started","chatId":"abc-123","userId":"user-456","timestamp":"2024-12-11T18:34:22.000Z"}
{"level":"warn","message":"Rate limit exceeded","ip":"192.168.1.1","endpoint":"/api/internal/nimbus-session","timestamp":"2024-12-11T18:34:23.000Z"}
```

Логи ротируются ежедневно, хранятся 14 дней, легко парсятся и агрегируются.

Health check endpoint `/api/health` возвращает детальный статус:
```json
{
  "status": "healthy",
  "uptime": 86400,
  "memory": {"used": "120MB", "total": "512MB"},
  "connections": {"active": 15, "max": 100},
  "dependencies": {
    "nimbusApi": "connected",
    "mcpServers": "2 active"
  }
}
```

Rate limiting защищает от брутфорса:
- `/api/internal/*` — 5 запросов в минуту
- `/api/chats`, `/api/projects` — 20 запросов в минуту  
- Публичные эндпоинты — 100 запросов в минуту

При превышении клиент получает HTTP 429 с заголовком `Retry-After`.

Validation middleware отклоняет невалидные запросы до route handler:
```javascript
// Пример: создание профиля
POST /api/profiles
{
  "name": "",           // ❌ Validation error: name required
  "port": 99999         // ❌ Validation error: port must be 1-65535
}
// → HTTP 400 с детальными ошибками по полям
```

Централизованный error handler ловит все ошибки, логирует их с контекстом, возвращает клиенту безопасный JSON (без stack traces в production).

## Критерии приёмки

**К1.** Validation middleware проверяет входные данные на всех эндпоинтах с req.body/query/params (используется Joi или Zod)

**К2.** Централизованный error handler возвращает унифицированные JSON ошибки без stack traces в production

**К3.** Тестовое покрытие ≥80% для критичных модулей: auth endpoints, chat management, project/profile CRUD, WebSocket handlers

**К4.** Winston logger записывает structured logs (JSON) с rotation (daily, max 14 дней хранения)

**К5.** Rate limiting настроен для: `/api/internal/*` (5 req/min), `/api/chats` и `/api/projects` (20 req/min), публичные эндпоинты (100 req/min)

**К6.** Cached user data signature (HMAC) проверяется в `/api/internal/nimbus-session` при использовании fallback user data

**К7.** Dev порты (5173) включаются в allowedOrigins только при NODE_ENV=development

**К8.** Service layer создан для: auth (проверка токенов, подписи), chat (управление сессиями, синхронизация), project/profile (CRUD операции)

**К9.** ESLint + Prettier настроены с конфигом для Node.js, pre-commit hook через husky проверяет staged файлы

**К10.** OpenAPI/Swagger документация доступна на `/api/docs`, описывает все публичные эндпоинты с примерами

**К11.** Dockerfile (multi-stage build) + docker-compose.yml для dev и production окружений

**К12.** GitHub Actions workflow запускает тесты, линтер и type checks на каждый push/PR

**К13.** `/api/health` endpoint возвращает детальный статус: uptime, память, активные соединения, статус зависимостей

**К14.** Security-критичные события логируются с уровнем warn/error: failed auth attempts, rate limit violations, path traversal attempts, invalid control tokens

## Пользовательские истории

1. Как backend разработчик, я хочу запустить тесты одной командой, чтобы убедиться что мои изменения ничего не сломали

2. Как новый член команды, я хочу открыть API документацию в браузере, чтобы быстро понять все доступные эндпоинты без чтения кода

3. Как DevOps инженер, я хочу поднять приложение через docker-compose, чтобы не настраивать окружение вручную

4. Как разработчик, я хочу видеть в логах структурированные записи с timestamp и контекстом, чтобы быстро диагностировать проблемы

5. Как maintainer проекта, я хочу чтобы линтер и форматтер запускались автоматически перед коммитом, чтобы весь код был в едином стиле

6. Как системный администратор, я хочу мониторить health endpoint, чтобы знать когда сервис начинает деградировать

7. Как security engineer, я хочу видеть в логах все подозрительные попытки доступа, чтобы выявлять атаки

8. Как backend разработчик, я хочу чтобы validation отклонял невалидные запросы до route handler, чтобы не писать проверки вручную в каждом эндпоинте

9. Как frontend разработчик, я хочу получать понятные JSON ошибки с кодами и описаниями, чтобы показывать пользователю адекватные сообщения

10. Как владелец сервиса, я хочу чтобы rate limiting защищал от DoS атак, чтобы один злоумышленник не мог положить всю систему

11. Как разработчик новой фичи, я хочу переиспользовать бизнес-логику из service layer, чтобы не дублировать код между эндпоинтами

12. Как reviewer кода, я хочу чтобы CI автоматически проверял тесты и линтер на PR, чтобы не тратить время на очевидные проблемы

13. Как backend разработчик, я хочу чтобы логи автоматически ротировались и удалялись через 14 дней, чтобы диск не переполнялся

14. Как тестировщик, я хочу чтобы тесты покрывали критичные сценарии (auth, chat CRUD, file operations), чтобы регрессии выявлялись автоматически

15. Как senior разработчик, я хочу чтобы централизованный error handler логировал все необработанные исключения, чтобы ни одна ошибка не пропала

## Решения по реализации

### Validation Layer

**Библиотека:** Joi (более mature чем Zod, отличная TypeScript поддержка)

**Middleware pattern:**
```javascript
// middleware/validation.mjs
export function validateBody(schema) {
  return (req, res, next) => {
    const { error, value } = schema.validate(req.body, { abortEarly: false });
    if (error) {
      return res.status(400).json({
        error: 'Validation failed',
        details: error.details.map(d => ({ field: d.path.join('.'), message: d.message }))
      });
    }
    req.body = value;
    next();
  };
}
```

**Применение:** Создать схемы для всех эндпоинтов с req.body/query/params в `schemas/` директории. Переписать существующие inline валидации (validateProfile, validateProject) через Joi схемы.

### Error Handling

**Централизованный handler:**
```javascript
// middleware/error-handler.mjs
export function errorHandler(err, req, res, next) {
  logger.error('Unhandled error', {
    error: err.message,
    stack: process.env.NODE_ENV === 'development' ? err.stack : undefined,
    path: req.path,
    method: req.method
  });
  
  res.status(err.status || 500).json({
    error: err.message || 'Internal server error',
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
  });
}

// Регистрация в конце middleware цепочки
app.use(errorHandler);
```

**Custom error classes:**
```javascript
class ValidationError extends Error { status = 400; }
class UnauthorizedError extends Error { status = 401; }
class NotFoundError extends Error { status = 404; }
```

### Testing Infrastructure

**Framework:** Встроенный Node.js test runner (уже используется в проекте) + supertest для HTTP assertions

**Структура тестов:**
```
test/
  server/
    unit/
      services/           # Юнит-тесты service layer
        auth.test.mjs
        chat.test.mjs
        project.test.mjs
    integration/
      endpoints/          # Интеграционные тесты эндпоинтов
        auth.test.mjs
        chat.test.mjs
        profiles.test.mjs
        projects.test.mjs
  fixtures/               # Тестовые данные
```

**Coverage target:** ≥80% для критичных модулей. Используем встроенный `--experimental-test-coverage` флаг Node.js.

**Прецедент:** `test/mcp-extensions.test.mjs` показывает паттерн для unit тестов, `services/nimbus-api/test/*.test.mjs` — для integration тестов через supertest.

### Logging System

**Библиотека:** Winston — industry standard, отличная ecosystem

**Конфигурация:**
```javascript
// config/logger.mjs
import winston from 'winston';

export const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  transports: [
    new winston.transports.Console({
      format: process.env.NODE_ENV === 'development'
        ? winston.format.combine(winston.format.colorize(), winston.format.simple())
        : winston.format.json()
    }),
    new winston.transports.DailyRotateFile({
      filename: 'logs/app-%DATE%.log',
      datePattern: 'YYYY-MM-DD',
      maxFiles: '14d',
      level: 'info'
    }),
    new winston.transports.DailyRotateFile({
      filename: 'logs/error-%DATE%.log',
      datePattern: 'YYYY-MM-DD',
      maxFiles: '14d',
      level: 'error'
    })
  ]
});
```

**Применение:** Заменить все `console.log/warn/error` на `logger.info/warn/error`. Добавить структурированный контекст в логи security событий.

### Rate Limiting

**Библиотека:** express-rate-limit — простая, проверенная

**Конфигурация:**
```javascript
// middleware/rate-limit.mjs
import rateLimit from 'express-rate-limit';

export const internalRateLimit = rateLimit({
  windowMs: 60_000,
  max: 5,
  message: { error: 'Too many requests to internal endpoint' }
});

export const chatRateLimit = rateLimit({
  windowMs: 60_000,
  max: 20,
  message: { error: 'Too many chat requests' }
});

export const publicRateLimit = rateLimit({
  windowMs: 60_000,
  max: 100,
  message: { error: 'Too many requests' }
});
```

**Применение:** Удалить существующий custom rate limiting код (строки 145-177 в server.mjs), использовать middleware из библиотеки.

### Service Layer

**Структура:**
```
services/
  auth-service.mjs        # signUserData, verifyUserSignature, session management
  chat-service.mjs        # readChats, saveChatTurn, chat CRUD
  project-service.mjs     # validateProject, project CRUD
  profile-service.mjs     # validateProfile, profile CRUD, SSH operations
```

**Принцип:** Route handlers только обрабатывают HTTP (parsing, validation, response), вся бизнес-логика в сервисах. Упрощает тестирование и переиспользование.

**Прецедент:** Существующие функции `validateProfile`, `validateProject`, `readChats`, `saveChats` уже образуют неявный service layer — нужно формализовать структуру.

### Code Quality Tools

**ESLint config:**
```javascript
// eslint.config.mjs
export default [
  { 
    files: ['**/*.mjs'],
    languageOptions: { ecmaVersion: 2024, sourceType: 'module' },
    rules: {
      'no-unused-vars': 'error',
      'no-console': 'warn',
      'prefer-const': 'error'
    }
  }
];
```

**Prettier config:**
```json
{
  "semi": true,
  "singleQuote": true,
  "trailingComma": "es5",
  "printWidth": 120
}
```

**Husky pre-commit hook:**
```bash
#!/bin/sh
npm run lint
npm test
```

### API Documentation

**Библиотеки:** swagger-ui-express + swagger-jsdoc

**Конфигурация:**
```javascript
// config/swagger.mjs
import swaggerJsdoc from 'swagger-jsdoc';

export const swaggerSpec = swaggerJsdoc({
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Nimbus Console API',
      version: '0.9.18',
      description: 'Professional terminal-console for Claude'
    },
    servers: [{ url: 'http://localhost:4178' }]
  },
  apis: ['./server.mjs', './routes/*.mjs']
});
```

**JSDoc комментарии над route handlers:**
```javascript
/**
 * @swagger
 * /api/profiles:
 *   get:
 *     summary: Get all SSH profiles
 *     responses:
 *       200:
 *         description: Array of profiles
 */
app.get('/api/profiles', guardLocal, async (req, res) => { ... });
```

### Docker Infrastructure

**Dockerfile (multi-stage):**
```dockerfile
FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci --production

FROM node:20-alpine
WORKDIR /app
COPY --from=builder /app/node_modules ./node_modules
COPY . .
EXPOSE 4178
CMD ["node", "server.mjs"]
```

**docker-compose.yml:**
```yaml
version: '3.8'
services:
  nimbus-console:
    build: .
    ports:
      - "4178:4178"
    environment:
      - NODE_ENV=production
    volumes:
      - ./logs:/app/logs
```

### CI/CD Pipeline

**GitHub Actions workflow:**
```yaml
# .github/workflows/ci.yml
name: CI
on: [push, pull_request]
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-node@v3
        with: { node-version: 20 }
      - run: npm ci
      - run: npm run lint
      - run: npm test
      - run: npm run build
```

### Health Check Endpoint

**Реализация:**
```javascript
app.get('/api/health', guardLocal, (req, res) => {
  const memUsage = process.memoryUsage();
  res.json({
    status: 'healthy',
    uptime: Math.floor(process.uptime()),
    memory: {
      used: `${Math.round(memUsage.heapUsed / 1024 / 1024)}MB`,
      total: `${Math.round(memUsage.heapTotal / 1024 / 1024)}MB`
    },
    connections: {
      terminal: sessions.size,
      chat: chatSessions.size,
      setup: setupSessions.size
    },
    dependencies: {
      nimbusApi: nimbusApiBase ? 'connected' : 'disconnected',
      mcpServers: mcpExtensions.listServers().filter(s => s.status === 'connected').length
    }
  });
});
```

### Security Improvements

**К6 — HMAC signature уже реализован** (строки 50-60), нужно только убедиться что проверка `verifyUserSignature` вызывается при использовании `cachedUser` fallback.

**К7 — Условное включение dev портов:**
```javascript
const devOrigins = process.env.NODE_ENV === 'development' 
  ? [`http://localhost:5173`, `http://127.0.0.1:5173`] 
  : [];
const allowedOrigins = new Set([`http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`, ...devOrigins]);
```

**К14 — Security event logging:**
```javascript
// В guardLocal middleware
function guardLocal(req, res, next) {
  if (!isAllowedRequest(req)) {
    logger.warn('Unauthorized origin attempt', {
      origin: req.headers?.origin,
      host: req.headers?.host,
      ip: req.ip
    });
    return res.status(403).json({ error: 'Local app origin required.' });
  }
  next();
}
```

### Новые зависимости

Добавляются в проект:
- **joi** — schema validation (альтернатива: zod, но joi более mature)
- **winston** + **winston-daily-rotate-file** — structured logging с rotation
- **express-rate-limit** — rate limiting middleware
- **swagger-ui-express** + **swagger-jsdoc** — OpenAPI документация
- **supertest** — HTTP тестирование
- **eslint** — code linting
- **prettier** — code formatting
- **husky** — git hooks

Уже в стеке, переиспользуем:
- Node.js test runner (вместо Jest/Mocha)
- Express, ws, node-pty
- Существующий security audit code (path traversal protection, file filtering)

## Решения по тестированию

### Что считается хорошим тестом

**Принцип:** Тестировать внешнее поведение, а не детали реализации.

**Хорошо:**
```javascript
// Тест проверяет HTTP контракт
test('POST /api/profiles returns 400 for invalid port', async () => {
  const response = await request(app)
    .post('/api/profiles')
    .send({ name: 'Test', host: 'example.com', port: 99999 });
  
  assert.strictEqual(response.status, 400);
  assert.match(response.body.error, /port/i);
});
```

**Плохо:**
```javascript
// Тест завязан на детали реализации
test('validateProfile throws ValidationError', () => {
  assert.throws(() => validateProfile({ port: 99999 }), ValidationError);
});
```

### Модули покрываемые тестами

**Unit тесты (service layer):**
- `services/auth-service.mjs` — signUserData, verifyUserSignature
- `services/chat-service.mjs` — readChats, saveChatTurn, recoverChatReplies
- `services/project-service.mjs` — validateProject, CRUD операции
- `services/profile-service.mjs` — validateProfile, buildSshArgs, shellQuote

**Integration тесты (HTTP endpoints):**
- Auth: `/api/account/status`, `/api/internal/nimbus-session`
- Profiles: `GET/POST/PUT/DELETE /api/profiles/:id`
- Projects: `GET/POST/PUT/DELETE /api/projects/:id`
- Chats: `GET/POST/PUT/DELETE /api/chats/:id`
- Health: `/api/health`

**WebSocket тесты:** Базовый smoke test для `/ws/terminal`, `/ws/chat` — подключение, отправка команды, получение ответа, закрытие.

### Швы для тестов

**Шов 1 — HTTP layer (integration):**
```javascript
import request from 'supertest';
import { app } from '../server.mjs';

test('GET /api/profiles returns profiles list', async () => {
  const response = await request(app).get('/api/profiles');
  assert.strictEqual(response.status, 200);
  assert(Array.isArray(response.body));
});
```

**Шов 2 — Service layer (unit):**
```javascript
import { validateProfile } from '../services/profile-service.mjs';

test('validateProfile accepts valid profile', () => {
  const profile = validateProfile({
    name: 'Test',
    host: 'example.com',
    username: 'user',
    port: 22
  });
  assert.strictEqual(profile.name, 'Test');
});
```

**Шов 3 — Utilities (unit):**
```javascript
import { shellQuote, validHost, validPort } from '../utils.mjs';

test('shellQuote escapes single quotes', () => {
  assert.strictEqual(shellQuote("it's"), "'it'\\''s'");
});
```

### Прецеденты в кодовой базе

**Существующий паттерн (test/mcp-extensions.test.mjs):**
- Node.js test runner с `describe`/`test`/`assert`
- Fixtures в `test/fixtures/`
- Setup/teardown через `beforeEach`/`afterEach`

**Существующий паттерн (services/nimbus-api/test/):**
- Supertest для HTTP assertions
- Mock данных через fixtures
- Асинхронные тесты с `await`

Новые тесты следуют этим паттернам: Node.js test runner + supertest + fixtures.

## Вне рамок

**Database migrations** — не делаем, так как проект использует file-based storage (JSON файлы), а не SQL/NoSQL базу. Если в будущем добавится PostgreSQL/MongoDB — миграции станут частью отдельной спеки.

**Metrics collection** (Prometheus, StatsD) — не делаем в этой итерации. Health endpoint покрывает базовый мониторинг, full-featured метрики будут отдельной задачей когда проект выйдет на production нагрузку.

**TypeScript migration** — не делаем. Проект написан на чистом ESM JavaScript с JSDoc для типов, переход на TypeScript потребует переписать весь код и усложнит билд. ESLint + JSDoc дают достаточную type safety для текущего масштаба.

**GraphQL API** — не делаем. REST API полностью покрывает потребности, GraphQL добавит complexity без явных преимуществ для desktop-first приложения.

**Load balancing / Horizontal scaling** — не делаем. Nimbus Console это desktop app с локальным backend на 127.0.0.1, horizontal scaling не нужен.

## Прочие заметки

**Последовательность реализации:** Рекомендуется делать в таком порядке:
1. Logging → видим что происходит при дальнейших изменениях
2. Error handling → отлавливаем проблемы централизованно
3. Validation → защищаем эндпоинты от невалидных данных
4. Service layer → отделяем бизнес-логику перед написанием тестов
5. Testing → покрываем тестами refactored код
6. Rate limiting → добавляем защиту от DoS
7. Code quality tools → автоматизируем проверки
8. Documentation → документируем готовый API
9. Docker + CI/CD → автоматизируем сборку и тестирование

**Обратная совместимость:** Все изменения backward-compatible, существующий frontend не затрагивается. API контракты остаются прежними, меняется только внутренняя реализация.

**Security audit findings:** Спека закрывает рекомендации из security-audit-report.md:
- К5 — rate limiting для internal endpoints (средний приоритет)
- К6 — проверка HMAC signature для cached user (средний приоритет)
- К7 — условное включение dev портов (низкий приоритет)
- К14 — логирование security событий (низкий приоритет)

**Файловая структура после реализации:**
```
/server.mjs               # Уменьшится с 3477 до ~800 строк (только routing)
/middleware/              # Validation, error handling, rate limit
/services/                # Бизнес-логика
/schemas/                 # Joi validation schemas
/config/                  # Logger, swagger configuration
/test/server/             # Новые тесты
/.github/workflows/       # CI pipeline
/docker-compose.yml       # Docker окружение
```
