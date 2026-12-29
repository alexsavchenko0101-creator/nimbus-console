# Nimbus Console — Installation Guide

## 🚀 Quick Install

### macOS / Linux (одной командой)

```bash
curl -fsSL https://nimbus.yourdomain.com/install.sh | sh
```

### Локальная установка (для разработки)

```bash
curl -fsSL http://localhost:4178/install.sh | NIMBUS_SERVER=http://localhost:4178 sh
```

### Кастомный сервер

```bash
curl -fsSL https://custom-server.com/install.sh | NIMBUS_SERVER=https://custom-server.com sh
```

---

## 📦 Что устанавливается

### macOS
- **Путь:** `/Applications/Nimbus Console.app`
- **Формат:** DMG образ
- **Архитектуры:** arm64 (Apple Silicon), x64 (Intel)
- **Запуск:** `open -a 'Nimbus Console'` или через Launchpad

### Linux
- **Путь:** `~/.local/bin/nimbus-console`
- **Формат:** AppImage
- **Архитектуры:** x64, arm64
- **Запуск:** `nimbus-console` (если `~/.local/bin` в PATH)

---

## 🔄 Обновление

Запустите ту же команду установки — скрипт автоматически:
- Скачает последнюю версию
- Удалит старую версию
- Установит новую

```bash
curl -fsSL https://nimbus.yourdomain.com/install.sh | sh
```

---

## 🛠 Ручная установка

### macOS

1. Скачайте DMG:
   ```bash
   curl -LO https://nimbus.yourdomain.com/releases/Nimbus-Console-0.8.0-arm64.dmg
   ```

2. Смонтируйте образ:
   ```bash
   open Nimbus-Console-0.8.0-arm64.dmg
   ```

3. Перетащите приложение в `/Applications`

### Linux

1. Скачайте AppImage:
   ```bash
   curl -LO https://nimbus.yourdomain.com/releases/Nimbus-Console-0.8.0-x64.AppImage
   ```

2. Сделайте исполняемым:
   ```bash
   chmod +x Nimbus-Console-0.8.0-x64.AppImage
   ```

3. Запустите:
   ```bash
   ./Nimbus-Console-0.8.0-x64.AppImage
   ```

---

## 🔐 Безопасность

### Проверка скрипта

Перед установкой можно проверить скрипт:

```bash
curl -fsSL https://nimbus.yourdomain.com/install.sh | less
```

### Переменные окружения

- `NIMBUS_SERVER` — URL сервера с релизами (по умолчанию: `https://nimbus.yourdomain.com`)

---

## 📋 Системные требования

### macOS
- macOS 11.0 (Big Sur) или новее
- Apple Silicon (arm64) или Intel (x64)

### Linux
- glibc 2.28+
- X11 или Wayland
- x86_64 или arm64

---

## 🐛 Решение проблем

### macOS: "Программа повреждена"

Снимите карантин:
```bash
sudo xattr -rd com.apple.quarantine /Applications/Nimbus\ Console.app
```

### Linux: AppImage не запускается

Установите FUSE:
```bash
# Ubuntu/Debian
sudo apt install libfuse2

# Fedora
sudo dnf install fuse-libs
```

### Не удается скачать

Проверьте доступность сервера:
```bash
curl -I https://nimbus.yourdomain.com/install.sh
```

---

## 📞 Поддержка

- **Документация:** https://nimbus.yourdomain.com/docs
- **GitHub Issues:** https://github.com/alexsavchenko0101-creator/nimbus-console/issues
- **Email:** support@yourdomain.com

---

## 🔧 Для разработчиков

### Публикация нового релиза

1. Соберите приложение:
   ```bash
   npm run desktop:mac
   ```

   Для AppImage выберите команду под архитектуру Linux-хоста и установленного Node.js. Для сборки `node-pty` нужны Python 3, Make и компилятор C++.
   ```bash
   npm run desktop:linux:x64    # Linux x86_64
   npm run desktop:linux:arm64  # Linux aarch64
   ```

   Команда создаёт `release/Nimbus-Console-<версия>-<x64 или arm64>.AppImage` без публикации. Внутри образа electron-builder создаёт `nimbus-console.desktop` из `build.linux.desktop.entry`.

2. Скопируйте в `releases/`:
   ```bash
   cp release/*.dmg releases/
   ```

3. Обновите `releases/releases.json`:
   ```json
   {
     "versions": [
       {
         "version": "0.9.0",
         "releaseDate": "2026-12-01",
         "changelog": ["New features..."],
         "files": [...]
       },
       ...
     ]
   }
   ```

4. Перезапустите сервер:
   ```bash
   npm run server
   ```

### Тестирование локально

```bash
# Запустить сервер
npm run server

# В другом терминале
curl -fsSL http://localhost:4178/install.sh | NIMBUS_SERVER=http://localhost:4178 sh
```
