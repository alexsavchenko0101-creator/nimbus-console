# 08: Testing — Unit Tests

**Статус:** done

**Блокируется:** 03, 04

**Закрывает критерии:** К3 (частично)

## Что построить

Service layer функции покрыты unit тестами через Node.js test runner. Тесты проверяют бизнес-логику в изоляции: auth service (sign/verify signatures), chat service (recover replies, chat CRUD), project/profile services (validation, utils). Fixtures в test/fixtures/ содержат тестовые данные. Команда `npm test` запускает тесты и показывает coverage.

## Критерии приёмки

- [ ] `test/server/unit/services/auth.test.mjs` создан
- [ ] Тесты auth service покрывают: signUserData возвращает корректный HMAC, verifyUserSignature принимает валидный signature, verifyUserSignature отклоняет невалидный signature
- [ ] `test/server/unit/services/chat.test.mjs` создан
- [ ] Тесты chat service покрывают: recoverChatReplies восстанавливает streaming messages, getChatById находит чат по id, pushChatMessage добавляет сообщение и обновляет timestamp
- [ ] `test/server/unit/services/project.test.mjs` создан
- [ ] Тесты project service покрывают: validateProject принимает валидный проект, validateProject отклоняет невалидный path/name, resolveProjectFile блокирует path traversal
- [ ] `test/server/unit/services/profile.test.mjs` создан
- [ ] Тесты profile service покрывают: validateProfile принимает валидный профиль, validateProfile отклоняет невалидный port/host, shellQuote корректно экранирует single quotes, buildSshArgs правильно строит аргументы для разных proxy типов
- [ ] Fixtures в test/fixtures/ содержат mock данные: valid/invalid profiles, projects, chats, user data
- [ ] package.json содержит script: `"test": "node --test test/**/*.test.mjs"`
- [ ] Все unit тесты проходят при запуске npm test
- [ ] Тесты используют Node.js assert module, не зависят от внешних моков
