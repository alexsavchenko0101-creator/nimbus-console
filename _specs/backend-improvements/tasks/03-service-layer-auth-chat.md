# 03: Service Layer — Auth & Chat

**Статус:** done

**Блокируется:** ничем (можно брать сразу)

**Закрывает критерии:** К8 (частично)

## Что построить

Бизнес-логика auth и chat вынесена в отдельные сервисы. Auth service содержит функции для работы с user data подписями (signUserData, verifyUserSignature), session management. Chat service содержит функции для чтения/сохранения чатов, восстановления реплик, синхронизации с облаком. Route handlers в server.mjs только обрабатывают HTTP запросы и делегируют логику сервисам.

## Критерии приёмки

- [x] `services/auth-service.mjs` создан с экспортируемыми функциями
- [x] Auth service содержит signUserData, verifyUserSignature (перенесены из server.mjs)
- [x] Auth service содержит setAccountScope, closeUserWorkspaceProcesses для управления сессиями
- [x] `services/chat-service.mjs` создан с экспортируемыми функциями
- [x] Chat service содержит readChats, readChatBackup, saveChatTurn для работы с хранилищем
- [x] Chat service содержит recoverChatReplies для восстановления незавершённых реплик
- [x] Chat service содержит migrateLocalChatsToCloud для синхронизации с облаком
- [x] Chat service содержит getChatById, pushChatMessage — утилиты работы с чатами
- [x] Route handlers в server.mjs используют функции из сервисов вместо inline логики
- [x] Все функции сервисов принимают явные параметры, не зависят от глобального состояния где возможно
- [x] Сервисы не импортируют Express типы, работают с чистыми данными
