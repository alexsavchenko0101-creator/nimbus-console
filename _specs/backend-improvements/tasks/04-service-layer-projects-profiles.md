# 04: Service Layer — Projects & Profiles

**Статус:** done

**Блокируется:** ничем (можно брать сразу)

**Закрывает критерии:** К8 (частично)

## Что построить

Бизнес-логика projects и profiles вынесена в отдельные сервисы. Project service содержит валидацию проектов, CRUD операции, работу с background results. Profile service содержит валидацию профилей, построение SSH команд, работу с proxy. Route handlers только обрабатывают HTTP (parsing, validation через middleware, response), вся логика в сервисах.

## Критерии приёмки

- [x] `services/project-service.mjs` создан с экспортируемыми функциями
- [x] Project service содержит validateProject (перенесена из server.mjs)
- [x] Project service содержит readProjects, saveProjects для работы с хранилищем
- [x] Project service содержит resolveProjectFile, createBackgroundSnapshot для файловых операций
- [x] `services/profile-service.mjs` создан с экспортируемыми функциями
- [x] Profile service содержит validateProfile (перенесена из server.mjs)
- [x] Profile service содержит readProfiles, saveProfiles для работы с хранилищем
- [x] Profile service содержит buildSshArgs, shellQuote, expandHome — утилиты SSH
- [x] Profile service содержит validHost, validPort, validName, validProxyPassword — валидаторы
- [x] Profile service содержит proxyRequiresPassword, remoteDirectoryCommand — вспомогательные функции
- [x] Route handlers используют функции из сервисов вместо inline логики
- [x] Сервисы не импортируют Express типы, работают с чистыми данными
