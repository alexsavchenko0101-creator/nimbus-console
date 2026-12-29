# 13: Docker Infrastructure

**Статус:** done

**Блокируется:** ничем (можно брать сразу)

**Закрывает критерии:** К11

## Что построить

Multi-stage Dockerfile собирает production образ с минимальным размером. Docker-compose.yml позволяет поднять полное окружение одной командой docker-compose up для локальной разработки и production. Образ содержит Node.js runtime, backend код, frontend build, логи монтируются как volume для персистентности.

## Критерии приёмки

- [ ] `Dockerfile` создан с multi-stage build: builder stage для установки dependencies, runtime stage для запуска
- [ ] Builder stage использует node:20-alpine, копирует package*.json, запускает npm ci --production
- [ ] Runtime stage копирует node_modules из builder, копирует backend код и frontend build
- [ ] Dockerfile экспонирует порт 4178
- [ ] CMD запускает: node server.mjs
- [ ] `docker-compose.yml` создан с сервисом nimbus-console
- [ ] Docker-compose монтирует volume для логов: ./logs:/app/logs
- [ ] Docker-compose пробрасывает порт: 4178:4178
- [ ] Docker-compose устанавливает environment: NODE_ENV=production (или development для dev compose)
- [ ] `docker-compose.dev.yml` создан для локальной разработки с hot reload (опционально)
- [ ] .dockerignore создан с исключениями: node_modules/, logs/, .git/, dist/, desktop/
- [ ] docker-compose up успешно поднимает приложение, доступно на localhost:4178
- [ ] Образ собирается без errors: docker build -t nimbus-console .
