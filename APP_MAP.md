# Nimbus Console — карта приложения

## Назначение

Нативное macOS-приложение для работы с кодом в локальных проектах. В пилотном режиме пользователи входят по приглашению Nimbus и используют общий APINET-шлюз; баланс в рублях и учёт расходов ведутся отдельно для каждого пользователя. APINET-ключ хранится только на серверной стороне Nimbus.

## Компоненты

```mermaid
flowchart LR
  Renderer[React UI<br/>src/main.jsx] <-->|IPC bridge| Preload[Electron preload<br/>desktop/preload.cjs]
  Preload <--> Main[Electron main<br/>desktop/main.cjs]
  Renderer <-->|REST + WebSocket| Local[Локальный Express<br/>server.mjs]
  Main -->|HTTPS: вход, регистрация| Hosted[Hosted Nimbus API<br/>services/nimbus-api]
  Local -->|HTTPS: модели и аккаунт| Hosted
  Hosted -->|Резерв, списание или возврат| DB[(PostgreSQL)]
  Hosted -->|APINET key остаётся здесь| APINET[APINET gateway]
  Local -->|Разрешённые действия с файлами| Project[Папка проекта на Mac]
  Local -->|SSH / при настроенном профиле| Remote[Удалённый сервер]
```

### 1. macOS-клиент

- `desktop/main.cjs` — Electron main process: окно приложения, выбор существующей папки или создание новой папки проекта, вход/выход Nimbus, хранение сессии через macOS `safeStorage`, открытие окна авторизации и запуск локального backend.
- `desktop/preload.cjs` — узкий IPC-мост к функциям main process; renderer изолирован и не получает Node.js-доступ.
- `src/main.jsx` — React-интерфейс: вход и регистрация по приглашению, рабочее пространство, проекты, чаты, аккаунт и баланс, управление SSH-профилями и прокси.
- `src/*.css` — оформление интерфейса.
- `scripts/prepare-desktop.mjs` — подготовка файлов локального backend/runtime для упаковки Electron.
- `desktop/staging/backend/` и `desktop/staging/runtime/node` — backend и Node runtime, включаемые в desktop-сборку.

### 2. Локальный backend на Mac

`server.mjs` — локальный Express-сервис. Он хранит профиль аккаунта, проекты и чаты в пользовательской папке приложения, а также предоставляет интерфейсу API для:

- статуса сервиса, аккаунта, баланса, моделей и теста шлюза;
- приглашений, списка пользователей и выдачи пилотных кредитов владельцем;
- локальных проектов и чатов;
- файловых операций внутри выбранной папки проекта;
- локального coding-agent цикла: контекст проекта → Nimbus API → отображение ответа и tool calls;
- SSH-профилей, настройки окружения сервера и удалённого режима.

Локальный сервис должен слушать только loopback-интерфейс. Действия с shell требуют подтверждения пользователя. Доступ к файлам ограничивается корнем выбранного проекта. `remote-file-bridge.py` выполняет ограниченные файловые операции в удалённом проекте; `proxy-connector.mjs` поддерживает SOCKS5 и HTTP(S) CONNECT для SSH/auth-сценариев.

### 3. Hosted Nimbus API

`services/nimbus-api/` — самостоятельный Node.js-сервис с PostgreSQL и Caddy:

- `server.mjs` — запуск, загрузка конфигурации и создание Postgres pool;
- `src/nimbus-api.mjs` — HTTP API, вход/регистрация, админские операции, каталог моделей и потоковый relay к APINET;
- `src/nimbus-identity.mjs` — пользователи, пароли, сессии, приглашения, рублёвые кошельки, журнал операций, резервирование и расчёт списаний;
- `migrations/002_identity_gateway.sql` — схема Nimbus аккаунтов и биллинга;
- `compose.yaml`, `Dockerfile`, `Caddyfile` — контейнеры API/Postgres и HTTPS-вход;
- `deploy-vps.sh`, `deploy.env.example` — подготовка чистого VPS и пример серверной конфигурации.

Основные маршруты: `/v1/auth/*`, `/v1/me`, `/v1/admin/*`, `/v1/models`, `/v1/messages`, `/health`. APINET API key и owner credentials должны оставаться на сервере и не попадать в renderer, локальные файлы проекта, git или логи.

### 4. Существующий отдельный код

- В `services/nimbus-api/src/proxys-world-client.mjs`, `proxy-commerce.mjs` и `postgres-proxy-repository.mjs` лежит отдельная интеграционная основа покупки прокси. Она не подключена к текущему hosted API и не участвует в Nimbus/APINET billing.
- `chat-bridge.py` и старый SSH/Claude Code сценарий относятся к прототипу удалённого режима. Это отдельный путь, не основной локальный APINET workflow.
- `release/` содержит собранные DMG и macOS app bundles. Это артефакты выпуска, не исходники.

## Поток запроса модели и денег

1. Пользователь входит или регистрируется по одноразовому коду приглашения.
2. Electron хранит выданный Nimbus session token зашифрованным через `safeStorage`; renderer получает только публичные данные аккаунта.
3. Локальный backend передаёт запрос и bearer token на HTTPS API Nimbus.
4. Hosted API проверяет баланс, резервирует предполагаемую стоимость, добавляет серверный APINET key и проксирует поток ответа.
5. По данным usage hosted API списывает фактическую стоимость и возвращает неиспользованный резерв.
6. История чата и файлы проекта сохраняются на Mac; тело запроса не должно сохраняться в Nimbus Postgres или логах.

## Текущие границы пилота

- Локальная разработка — основной сценарий; локальный Nimbus coding agent не запускает Claude Code CLI.
- Учетные записи создаются только по приглашению. Платежей, подписок и автоматического пополнения пока нет.
- Владелец вручную выдаёт пилотный баланс. Пользователь не должен видеть или вводить APINET key.
- Hosted API нужно отдельно настроить и запустить на VPS, включая TLS, секреты, миграции и firewall.
- Прокси-коммерция пока отключена; не добавлять её в текущий workflow без отдельного задания.

## Важное замечание по тарифам APINET

Для курса, указанного владельцем, `$100 = 2 700 ₽`, используется оценка `$1 = 27 ₽`. Ранее в каталоге APINET для `claude-sonnet-5-5` были просмотрены ставки: вход `$2/1M`, выход `$10/1M`, чтение prompt cache `$0.1/1M`, запись cache `$2.5/1M`. Это соответствует 54 ₽/1M входа, 270 ₽/1M выхода, 2,70 ₽/1M чтения cache и 67,50 ₽/1M записи cache.

Текущая конфигурация Nimbus хранит только `inputKopecksPerMillion` и `outputKopecksPerMillion` и отдельно cache-токены не тарифицирует. Поэтому эти числа — справочная себестоимость, а не автоматически утверждённый пользовательский тариф. Перед включением платного использования проверьте свежий каталог APINET и решите, как учитывать cache-read/cache-write и маржу.

## Основные файлы для быстрого старта

| Если нужно понять… | Открыть |
|---|---|
| общий продукт и локальный запуск | `README.md` |
| потоки данных, секреты и известные ограничения | `ARCHITECTURE.md` |
| UI и локальное состояние | `src/main.jsx` |
| локальный HTTP/WebSocket, agent, файлы и SSH | `server.mjs` |
| Electron IPC и secure storage | `desktop/main.cjs`, `desktop/preload.cjs` |
| серверный API и streaming relay | `services/nimbus-api/src/nimbus-api.mjs` |
| кошельки, приглашения и расчёт | `services/nimbus-api/src/nimbus-identity.mjs` |
| VPS-инструкция | `services/nimbus-api/README.md` |

