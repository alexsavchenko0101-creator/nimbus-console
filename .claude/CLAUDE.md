# Nimbus Console — Пилотный проект

Nimbus Console — это профессиональный терминал-консоль для работы с Claude через общий модельный шлюз. Пользователи управляют проектами, серверами и чатами в едином интерфейсе.

## Технический стек

- **Frontend:** React 19, Vite
- **Backend:** Node.js, Express, WebSocket
- **Desktop:** Electron
- **Styling:** Pure CSS, профессиональная дизайн-система
- **API:** Claude API (Anthropic)

## Структура проекта

```
/src
  main.jsx           # Главный React-компонент
  design-system.css  # Базовая дизайн-система (tokens, components)
  nimbus-pro.css     # Основной интерфейс (sidebar, rail, layout)
  chat-pro.css       # Чат-интерфейс (composer, messages)
  auth.css           # Страница авторизации
/server.mjs          # Backend сервер
/desktop             # Electron wrapper
```

## Дизайн-система

### Принципы
- **Нейтральная палитра:** Dark theme с белыми акцентами
- **Glass morphism:** Backdrop blur, прозрачность, глубина
- **Микроанимации:** Плавные transitions на всех интерактивных элементах
- **Professional-grade:** Уровень Linear/Vercel/Figma

### Цветовые токены
```css
--color-bg-base: #0a0b0d           /* Основной фон */
--color-bg-surface: #111317        /* Панели */
--color-bg-elevated: #18191e       /* Модалы */
--color-text-primary: #f5f5f7      /* Основной текст */
--color-text-secondary: #b0b4ba    /* Второстепенный */
--color-accent: #ffffff            /* Акцент (кнопки) */
--color-border-default: rgba(255, 255, 255, 0.1)
```

### Компоненты
- Buttons: `.btn`, `.btn-primary`, `.btn-secondary`, `.btn-ghost`
- Inputs: `.input`, `.select`, `.textarea`
- Glass panels: `.glass`, `.glass-elevated`
- Animations: `fadeIn`, `slideUp`, `pulse`, `shimmer`

## Команды разработки

```bash
npm run dev          # Dev-сервер (Vite)
npm run server       # Backend (порт 4178)
npm run build        # Production build
npm run desktop:dev  # Electron app
npm run desktop:mac  # Build для macOS
```

## Правила разработки

### CSS
- Все стили через CSS-переменные из design-system.css
- Не использовать инлайн-стили
- Новые компоненты добавлять в соответствующий файл (nimbus-pro/chat-pro)
- Responsive-first подход

### React
- Функциональные компоненты с hooks
- Минимум зависимостей
- Чистый код без лишних абстракций

### Коммиты
- Писать на английском
- Формат: `type: description`
- Добавлять Co-Authored-By для AI commits

## Архитектура

### Аутентификация
- JWT tokens через Nimbus API
- Хранение в localStorage
- Desktop app получает токен из браузера

### Чаты
- История в localStorage
- Привязка к проектам
- Поддержка изображений (vision)

### Серверы
- SSH подключения через backend
- WebSocket для терминала
- Прокси поддержка

## Безопасность

- Никогда не коммитить .env файлы
- API ключи только на сервере
- Валидация всех инпутов
- Санитизация markdown

## Skills

Проект использует Claude Code skills для автоматизации:
- `/code-review` — Ревью перед коммитом
- `/security-review` — Проверка безопасности
- `/handoff` — Передача между сессиями
- `/to-spec` — Создание спецификаций
- `/to-tasks` — Нарезка на задачи
- `/ship` — Подготовка релиза

## Контакты

- Owner: Nikita Maculskiy
- Project: Nimbus Console v0.8.0
- Status: Pilot / Active Development
