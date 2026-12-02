# Публикация релизов Nimbus Console на GitHub

## Автоматическая публикация

### Настройка GitHub Token

1. Создайте Personal Access Token на GitHub:
   - Перейдите в Settings → Developer settings → Personal access tokens → Tokens (classic)
   - Создайте новый token с правами `repo` (полный доступ к репозиториям)

2. Установите переменную окружения:
   ```bash
   export GH_TOKEN="your_github_token_here"
   ```

3. Запустите сборку с автоматической публикацией:
   ```bash
   npm run desktop:mac
   ```

electron-builder автоматически:
- Создаст GitHub Release с тегом `v{version}` из package.json
- Загрузит все артефакты из папки `release/`
- Опубликует файлы `latest-mac.yml`, `.dmg`, `.zip` и `.blockmap` файлы

## Ручная публикация

Если автоматическая публикация не работает или нужен контроль:

### 1. Соберите приложение локально

```bash
npm run desktop:mac
```

Это создаст файлы в папке `release/`:
- `Nimbus-Console-{version}-arm64.dmg`
- `Nimbus-Console-{version}-arm64.zip`
- `latest-mac.yml`
- `.blockmap` файлы

### 2. Создайте GitHub Release

1. Перейдите в репозиторий на GitHub
2. Нажмите "Releases" → "Create a new release"
3. Создайте новый тег: `v{version}` (например, `v0.8.8`)
4. Укажите название релиза: `Nimbus Console v{version}`
5. Добавьте описание изменений (changelog)

### 3. Загрузите артефакты

**ВАЖНО:** Загрузите ВСЕ следующие файлы из папки `release/`:

- ✅ `latest-mac.yml` — **обязательно** для автообновления
- ✅ `Nimbus-Console-{version}-arm64.dmg` — установщик для macOS
- ✅ `Nimbus-Console-{version}-arm64.zip` — архив для macOS
- ✅ `Nimbus-Console-{version}-arm64.dmg.blockmap` — для delta-обновлений
- ✅ `Nimbus-Console-{version}-arm64.zip.blockmap` — для delta-обновлений

### 4. Опубликуйте релиз

Нажмите "Publish release". После публикации:
- `latest-mac.yml` будет доступен по URL: `https://github.com/alexsavchenko0101-creator/nimbus-console/releases/latest/download/latest-mac.yml`
- electron-updater будет автоматически проверять обновления

## Проверка работы автообновления

После публикации релиза проверьте:

1. Файл доступен по URL:
   ```bash
   curl -L https://github.com/alexsavchenko0101-creator/nimbus-console/releases/latest/download/latest-mac.yml
   ```

2. В приложении откройте DevTools (Вид → Инструменты разработчика) и проверьте:
   - Вызовите проверку обновлений
   - Посмотрите логи electron-updater в консоли
   - Убедитесь, что нет ошибок 404

## Структура версионирования

- Формат версии: `{major}.{minor}.{patch}` (например, `0.8.8`)
- Git тег: `v{version}` (например, `v0.8.8`)
- Соответствие в `package.json`: поле `"version"` должно совпадать

## Troubleshooting

### Ошибка: "Cannot find latest-mac.yml"

**Причина:** Файл не загружен в GitHub Release или загружен с неправильным именем.

**Решение:**
1. Проверьте, что файл называется точно `latest-mac.yml` (не `latest.yml` и не `latest-mac.yaml`)
2. Убедитесь, что файл загружен в последний релиз (не в draft)
3. Проверьте доступность файла через curl (см. выше)

### Ошибка: "Release not found"

**Причина:** Тег версии в package.json не совпадает с тегом релиза на GitHub.

**Решение:**
1. Убедитесь, что версия в `package.json` совпадает с тегом релиза
2. Формат тега должен быть `v{version}` (с префиксом `v`)

### Ошибка: "GitHub API rate limit exceeded"

**Причина:** Слишком много запросов к GitHub API без аутентификации.

**Решение:**
1. Настройте GH_TOKEN (см. выше)
2. electron-updater будет использовать аутентифицированные запросы

## CI/CD автоматизация (будущее)

Для автоматической публикации при создании тега можно настроить GitHub Actions:

```yaml
# .github/workflows/release.yml
name: Release

on:
  push:
    tags:
      - 'v*'

jobs:
  build:
    runs-on: macos-latest
    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-node@v3
        with:
          node-version: '20'
      - run: npm ci
      - run: npm run desktop:mac
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

Это автоматически соберёт и опубликует релиз при создании git-тега.
