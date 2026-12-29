# 10: Health Check Endpoint

**Статус:** done

**Блокируется:** 01

**Закрывает критерии:** К13

## Что построить

Расширенный /api/health endpoint возвращает детальный статус сервера: uptime в секундах, использование памяти (heap used/total в MB), количество активных соединений (terminal, chat, setup sessions), статус внешних зависимостей (Nimbus API connected/disconnected, количество подключенных MCP серверов). Endpoint защищён guardLocal, возвращает JSON для мониторинга систем.

## Критерии приёмки

- [x] GET /api/health endpoint обновлён с детальной информацией
- [x] Возвращает status: 'healthy' (можно расширить до 'degraded'/'unhealthy' в будущем)
- [x] Возвращает uptime: Math.floor(process.uptime()) в секундах
- [x] Возвращает memory: { used: "XMB", total: "YMB" } на основе process.memoryUsage()
- [x] Возвращает connections: { terminal: N, chat: M, setup: K } на основе sessions/chatSessions/setupSessions.size
- [x] Возвращает dependencies: { nimbusApi: "connected"/"disconnected", mcpServers: N } на основе nimbusApiBase и mcpExtensions.listServers()
- [x] Endpoint защищён guardLocal middleware
- [x] Возвращает Content-Type: application/json
- [x] Всегда возвращает HTTP 200 (даже при degraded состоянии, статус в JSON)
- [x] Response time <100ms для быстрого health checking
