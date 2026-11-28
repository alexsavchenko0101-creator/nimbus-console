# Claude Code CLI через APINET

Обычная команда `claude` может показать экран входа Claude, если CLI не получил настройки gateway. Для отдельной CLI-сессии на Mac можно направить запросы напрямую в APINET. Это способ использовать Claude Code для разработки самого Nimbus.

> Этот вариант использует APINET API key на Mac и списывает запросы с общего аккаунта APINET. Он обходит Nimbus API и персональный баланс Nimbus. Не передавайте эту инструкцию с ключом знакомым и никогда не сохраняйте ключ в `.zshrc`, файлах проекта, git или команде, попавшей в историю shell.

## Запуск одной сессии

Установленный Claude Code CLI запускается в той же сессии Terminal с временными переменными. Вставьте блок целиком:

```zsh
cd ~/Desktop/Nimbus
(
  export ANTHROPIC_BASE_URL="https://apinet.cloud"
  export ANTHROPIC_MODEL="claude-sonnet-5-5"
  export ANTHROPIC_DEFAULT_SONNET_MODEL="claude-sonnet-5-5"
  read -rs 'ANTHROPIC_AUTH_TOKEN?Введите API key APINET (ввод скрыт): '
  printf '\n'
  export ANTHROPIC_AUTH_TOKEN
  claude --model claude-sonnet-5-5
)
```

В момент запроса вставьте APINET API key. Символы не отображаются. Введите его только в локальный Terminal; не отправляйте его в Nimbus чат или Claude Code как текст. Подоболочка завершится вместе с CLI, после чего переменные окружения исчезнут.

Если CLI уже открыт на экране входа Anthropic, выйдите из него командой `/exit` или нажмите `Ctrl+C`, затем запустите блок выше. В работающем gateway-сеансе `/status` должен показывать `https://apinet.cloud` и переменную `ANTHROPIC_AUTH_TOKEN`.

## Как это связано с Nimbus

- **Разработка репозитория через CLI:** команда выше направляет CLI непосредственно в APINET. Ключ доступен локальному процессу Claude Code и его дочерним shell-командам.
- **Работа пользователя в приложении Nimbus:** приложение отправляет запросы на hosted Nimbus API, который сам добавляет APINET key, резервирует и списывает личный баланс. Ключ не передаётся пользователю.
- **CLI друга через Nimbus:** прямой APINET блок выше ему не подходит. Для этого нужен безопасный способ выдать CLI личный Nimbus bearer token или локальный credential helper; его ещё нужно реализовать и проверить совместимость Claude Code с Nimbus relay.

Переменные `ANTHROPIC_BASE_URL` и `ANTHROPIC_AUTH_TOKEN` — штатный способ настроить сторонний gateway для Claude Code CLI; gateway-auth заменяет использование Claude.ai подписки в этой сессии. См. [документацию Claude Code по подключению к gateway](https://code.claude.com/docs/en/llm-gateway-connect).

