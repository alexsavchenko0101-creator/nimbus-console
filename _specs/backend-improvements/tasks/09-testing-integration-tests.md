# 09: Testing — Integration Tests

**Статус:** todo

**Блокируется:** 08, 05, 06

**Закрывает критерии:** К3 (частично)

## Что построить

HTTP эндпоинты и WebSockets покрыты integration тестами через supertest. Тесты проверяют полный request-response цикл: auth endpoints, profiles/projects CRUD, chats CRUD, health endpoint. WebSocket тесты проверяют базовое подключение и обмен сообщениями. Общее coverage ≥80% для критичных модулей. Команда `npm test` запускает все тесты (unit + integration).

## Критерии приёмки

- [ ] `test/server/integration/endpoints/auth.test.mjs` создан с тестами для /api/account/status, /api/internal/nimbus-session
- [ ] Тесты auth endpoints покрывают: status возвращает user при auth, status возвращает null без auth, internal session принимает валидный токен, internal session отклоняет невалидный токен
- [ ] `test/server/integration/endpoints/profiles.test.mjs` создан с тестами CRUD для /api/profiles
- [ ] Тесты profiles покрывают: GET возвращает массив, POST создаёт профиль, PUT обновляет профиль, DELETE удаляет профиль, POST с невалидными данными возвращает 400
- [ ] `test/server/integration/endpoints/projects.test.mjs` создан с тестами CRUD для /api/projects
- [ ] Тесты projects покрывают: GET возвращает массив, POST создаёт проект, PUT обновляет проект, DELETE удаляет проект, POST с невалидным path возвращает 400
- [ ] `test/server/integration/endpoints/chats.test.mjs` создан с тестами CRUD для /api/chats
- [ ] Тесты chats покрывают: GET возвращает чаты по projectId, POST создаёт чат, PUT обновляет title/model, DELETE удаляет чат
- [ ] `test/server/integration/endpoints/health.test.mjs` создан с тестом для /api/health
- [ ] Тест health покрывает: возвращает 200 с полным статусом (uptime, memory, connections, dependencies)
- [ ] `test/server/integration/websocket.test.mjs` создан с smoke tests для /ws/terminal, /ws/chat
- [ ] WebSocket тесты покрывают: подключение успешно, отправка сообщения получает ответ, закрытие соединения
- [ ] npm test запускает coverage report, показывает ≥80% для services/, middleware/, критичных route handlers
- [ ] Все integration тесты используют supertest для HTTP assertions
- [ ] Тесты очищают тестовые данные после каждого запуска (afterEach hooks)
