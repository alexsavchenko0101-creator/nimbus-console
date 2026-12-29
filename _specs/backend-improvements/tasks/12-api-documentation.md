# 12: API Documentation

**Статус:** done

**Блокируется:** ничем (можно брать сразу)

**Закрывает критерии:** К10

## Что построить

Интерактивная Swagger документация доступна на /api/docs. JSDoc комментарии над route handlers описывают каждый эндпоинт: summary, parameters, request body schema, responses с примерами. Swagger UI рендерит документацию в браузере, позволяет тестировать эндпоинты прямо из интерфейса. Документация покрывает все публичные эндпоинты (profiles, projects, chats, health, gateway).

## Критерии приёмки

- [ ] `config/swagger.mjs` создан с настройками swagger-jsdoc
- [ ] Swagger spec настроен: openapi 3.0.0, title "Nimbus Console API", version из package.json, server localhost:4178
- [ ] JSDoc комментарии добавлены над route handlers в server.mjs для эндпоинтов: /api/profiles*, /api/projects*, /api/chats*, /api/health, /api/gateway/*
- [ ] Каждый JSDoc содержит: @swagger tag, summary, parameters (path/query), requestBody schema (для POST/PUT), responses с примерами
- [ ] GET /api/docs endpoint создан, рендерит Swagger UI через swagger-ui-express
- [ ] Swagger UI доступен в браузере по http://localhost:4178/api/docs
- [ ] Документация отображает все публичные эндпоинты с примерами request/response
- [ ] Swagger UI позволяет отправлять test requests прямо из интерфейса
- [ ] Internal эндпоинты (/api/internal/*) не документированы (не публичные)
- [ ] Response schemas показывают структуру JSON ответов
