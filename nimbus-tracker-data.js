// Данные для Nimbus Launch Tracker
// Обновлено: 29 ноября 2026
// Источник: RELEASE_PLAN.md

const phases = [
  { 
    id:'E1', 
    title:'Доработка функционала', 
    short:'Критичное для релиза', 
    dates:'2 дек — 13 янв', 
    start:'2026-12-02', 
    end:'2027-01-13', 
    goal:'Email-верификация, платежная система, улучшения UI/UX и админ-панель.' 
  },
  { 
    id:'E2', 
    title:'Кросс-платформенная сборка', 
    short:'macOS, Linux, Windows', 
    dates:'14 — 27 янв', 
    start:'2027-01-14', 
    end:'2027-01-27', 
    goal:'Builds для всех платформ, code signing, notarization и auto-update.' 
  },
  { 
    id:'E3', 
    title:'Инфраструктура и деплой', 
    short:'Production окружение', 
    dates:'28 янв — 10 фев', 
    start:'2027-01-28', 
    end:'2027-02-10', 
    goal:'VPS setup, database backups, monitoring, CI/CD pipeline.' 
  },
  { 
    id:'E4', 
    title:'Тестирование и QA', 
    short:'Автотесты и security audit', 
    dates:'11 фев — 3 мар', 
    start:'2027-02-11', 
    end:'2027-03-03', 
    goal:'Unit/integration/E2E тесты, security audit, beta программа.' 
  },
  { 
    id:'E5', 
    title:'Документация', 
    short:'User docs и юридические', 
    dates:'4 — 17 мар', 
    start:'2027-03-04', 
    end:'2027-03-17', 
    goal:'User manual, API docs, Terms of Service, Privacy Policy.' 
  },
  { 
    id:'E6', 
    title:'Маркетинг и дистрибуция', 
    short:'Landing и каналы', 
    dates:'18 мар — 7 апр', 
    start:'2027-03-18', 
    end:'2027-04-07', 
    goal:'Website, marketing materials, support channels, launch strategy.' 
  },
  { 
    id:'E7', 
    title:'Юридические и финансы', 
    short:'Company setup', 
    dates:'18 мар — 7 апр', 
    start:'2027-03-18', 
    end:'2027-04-07', 
    goal:'Регистрация компании, licensing, pricing strategy, accounting.' 
  },
  { 
    id:'E8', 
    title:'Публичный релиз', 
    short:'Launch и мониторинг', 
    dates:'8 — 15 апр', 
    start:'2027-04-08', 
    end:'2027-04-15', 
    goal:'Soft launch, мониторинг, поддержка первых пользователей.' 
  }
];

const tasks = [
  // === Этап 1: Доработка функционала ===
  
  // 1.1 Аутентификация и безопасность
  {id:'P001', title:'Интеграция email-сервиса для верификации', description:'SendGrid/AWS SES/Resend. Email-шаблоны, защита от спама и ботов.', lane:'product', phase:'E1', due:'2026-12-05', priority:'P0', status:'todo', estimate:'3 дня'},
  {id:'P002', title:'Email-верификация при регистрации', description:'Генерация токенов, отправка писем, подтверждение и активация аккаунта.', lane:'product', phase:'E1', due:'2026-12-08', priority:'P0', status:'todo', estimate:'2 дня'},
  {id:'P003', title:'Восстановление пароля', description:'Генерация токенов сброса, email с ссылкой, secure flow для смены пароля.', lane:'product', phase:'E1', due:'2026-12-11', priority:'P0', status:'todo', estimate:'2 дня'},
  {id:'P004', title:'Улучшение безопасности сессий', description:'Автоматический logout при неактивности, multiple device management, просмотр активных сессий.', lane:'product', phase:'E1', due:'2026-12-14', priority:'P1', status:'todo', estimate:'2 дня'},
  {id:'P005', title:'Двухфакторная аутентификация (опционально)', description:'TOTP (Google Authenticator/Authy), backup codes, recovery процесс.', lane:'product', phase:'E1', due:'2026-12-20', priority:'P2', status:'todo', estimate:'3 дня'},
  
  // 1.2 Платежная система
  {id:'P006', title:'Выбор и интеграция платежного провайдера', description:'Stripe/YooKassa/CloudPayments для РФ. API интеграция, webhook handlers.', lane:'product', phase:'E1', due:'2026-12-18', priority:'P0', status:'todo', estimate:'4 дня'},
  {id:'P007', title:'UI для пополнения баланса', description:'Выбор суммы, платежные страницы, подтверждение и зачисление средств.', lane:'product', phase:'E1', due:'2026-12-23', priority:'P0', status:'todo', estimate:'3 дня'},
  {id:'P008', title:'История транзакций', description:'Детальная история операций, экспорт в PDF/CSV, уведомления о платежах.', lane:'product', phase:'E1', due:'2026-12-28', priority:'P1', status:'todo', estimate:'2 дня'},
  {id:'P009', title:'Тарифные планы (опционально)', description:'Подписки vs pay-as-you-go, различные уровни доступа, trial period.', lane:'product', phase:'E1', due:'2027-01-03', priority:'P2', status:'todo', estimate:'3 дня'},
  
  // 1.3 Улучшения UI/UX
  {id:'P010', title:'Onboarding для новых пользователей', description:'Welcome tour, quick start guide, tutorial mode.', lane:'product', phase:'E1', due:'2027-01-05', priority:'P1', status:'todo', estimate:'3 дня'},
  {id:'P011', title:'Улучшенная обработка ошибок', description:'Понятные сообщения об ошибках, recovery suggestions, error reporting.', lane:'product', phase:'E1', due:'2027-01-07', priority:'P1', status:'todo', estimate:'2 дня'},
  {id:'P012', title:'Настройки приложения', description:'Theme customization, keyboard shortcuts, notification preferences.', lane:'product', phase:'E1', due:'2027-01-09', priority:'P2', status:'todo', estimate:'2 дня'},
  {id:'P013', title:'Оптимизация производительности', description:'Оптимизация больших чатов, lazy loading для истории, кеширование данных.', lane:'product', phase:'E1', due:'2027-01-11', priority:'P1', status:'todo', estimate:'2 дня'},
  
  // 1.4 Background Jobs
  {id:'P014', title:'Улучшение мониторинга задач', description:'Real-time progress tracking, детальные логи выполнения, уведомления о завершении.', lane:'product', phase:'E1', due:'2027-01-13', priority:'P1', status:'todo', estimate:'2 дня'},
  
  // 1.5 Административная панель
  {id:'P015', title:'Owner dashboard improvements', description:'Invite management UI (revocation), user suspension/activation, balance reconciliation.', lane:'product', phase:'E1', due:'2027-01-13', priority:'P1', status:'todo', estimate:'2 дня'},
  
  // === Этап 2: Кросс-платформенная сборка ===
  
  // 2.1 macOS
  {id:'P016', title:'macOS x64 (Intel) сборка и тестирование', description:'Сборка через electron-builder, тестирование на Intel Mac.', lane:'product', phase:'E2', due:'2027-01-16', priority:'P0', status:'todo', estimate:'2 дня'},
  {id:'P017', title:'Apple Developer Account и certificates', description:'Регистрация, получение сертификатов для code signing.', lane:'product', phase:'E2', due:'2027-01-18', priority:'P0', status:'todo', estimate:'1 день'},
  {id:'P018', title:'Code signing и notarization для macOS', description:'Подпись приложения, notarization для Gatekeeper.', lane:'product', phase:'E2', due:'2027-01-21', priority:'P0', status:'todo', estimate:'2 дня'},
  {id:'P019', title:'Auto-update для macOS', description:'electron-updater настройка, release server или GitHub Releases, changelog в приложении.', lane:'product', phase:'E2', due:'2027-01-24', priority:'P1', status:'todo', estimate:'2 дня'},
  
  // 2.2 Linux
  {id:'P020', title:'AppImage для x64 и ARM64', description:'Сборка через electron-builder, desktop entry файл.', lane:'product', phase:'E2', due:'2027-01-25', priority:'P0', status:'todo', estimate:'2 дня'},
  {id:'P021', title:'Тестирование на Ubuntu/Debian', description:'Проверка установки и работы на популярных Linux дистрибутивах.', lane:'product', phase:'E2', due:'2027-01-26', priority:'P0', status:'todo', estimate:'1 день'},
  {id:'P022', title:'DEB/RPM пакеты (опционально)', description:'Debian/Ubuntu repository, RPM для Fedora/RHEL.', lane:'product', phase:'E2', due:'2027-01-27', priority:'P2', status:'todo', estimate:'2 дня'},
  
  // 2.3 Windows (опционально)
  {id:'P023', title:'Windows installer (NSIS/Squirrel)', description:'Windows signing certificate, installer customization, start menu shortcuts.', lane:'product', phase:'E2', due:'2027-01-27', priority:'P2', status:'todo', estimate:'3 дня'},
  
  // === Этап 3: Инфраструктура и деплой ===
  
  // 3.1 Production окружение
  {id:'P024', title:'Выбор и настройка VPS/Cloud provider', description:'AWS/DigitalOcean/Hetzner/Yandex Cloud, региональный выбор, backup и failover.', lane:'product', phase:'E3', due:'2027-01-30', priority:'P0', status:'todo', estimate:'2 дня'},
  {id:'P025', title:'Настройка TLS с Let\'s Encrypt', description:'Auto-renewal, HTTPS для всех endpoints, certificate monitoring.', lane:'product', phase:'E3', due:'2027-02-01', priority:'P0', status:'todo', estimate:'1 день'},
  {id:'P026', title:'PostgreSQL production setup', description:'Managed service или self-hosted, automated backups, connection pooling (PgBouncer).', lane:'product', phase:'E3', due:'2027-02-03', priority:'P0', status:'todo', estimate:'2 дня'},
  {id:'P027', title:'Reverse proxy и rate limiting', description:'Caddy/nginx configuration, DDoS protection, CDN для статики.', lane:'product', phase:'E3', due:'2027-02-05', priority:'P0', status:'todo', estimate:'2 дня'},
  
  // 3.2 Масштабируемость
  {id:'P028', title:'Horizontal scaling готовность', description:'Stateless API design проверка, Redis для session store, WebSocket sticky sessions.', lane:'product', phase:'E3', due:'2027-02-07', priority:'P1', status:'todo', estimate:'2 дня'},
  
  // 3.3 Мониторинг и логирование
  {id:'P029', title:'Application monitoring setup', description:'Sentry/Rollbar для error tracking, New Relic/DataDog/Prometheus для метрик.', lane:'product', phase:'E3', due:'2027-02-08', priority:'P0', status:'todo', estimate:'2 дня'},
  {id:'P030', title:'Logging infrastructure', description:'Structured logging (Winston/Pino), log aggregation, log retention policy.', lane:'product', phase:'E3', due:'2027-02-09', priority:'P1', status:'todo', estimate:'1 день'},
  {id:'P031', title:'Alerts и notifications', description:'Critical errors alerts (Telegram/Email/PagerDuty), database issues, high load warnings.', lane:'product', phase:'E3', due:'2027-02-10', priority:'P1', status:'todo', estimate:'1 день'},
  
  // 3.4 CI/CD Pipeline
  {id:'P032', title:'GitHub Actions CI/CD setup', description:'Automated tests on PR, build verification, deploy to staging/production.', lane:'product', phase:'E3', due:'2027-02-10', priority:'P1', status:'todo', estimate:'2 дня'},
  
  // === Этап 4: Тестирование и QA ===
  
  // 4.1 Автоматизированное тестирование
  {id:'P033', title:'Unit tests расширение', description:'Backend API endpoints, business logic (billing, auth), utilities. Target: >80% coverage.', lane:'product', phase:'E4', due:'2027-02-15', priority:'P0', status:'todo', estimate:'4 дня'},
  {id:'P034', title:'Integration tests', description:'API полные flows, database transactions, WebSocket connections, payment processing.', lane:'product', phase:'E4', due:'2027-02-20', priority:'P0', status:'todo', estimate:'4 дня'},
  {id:'P035', title:'E2E тесты', description:'Playwright/Cypress для UI, critical user journeys, cross-browser testing.', lane:'product', phase:'E4', due:'2027-02-25', priority:'P1', status:'todo', estimate:'4 дня'},
  
  // 4.2 Ручное тестирование
  {id:'P036', title:'Platform testing', description:'macOS (Intel и Apple Silicon), Linux (разные дистрибутивы), Windows.', lane:'product', phase:'E4', due:'2027-02-27', priority:'P0', status:'todo', estimate:'2 дня'},
  {id:'P037', title:'Performance testing', description:'Load testing (k6/Artillery), stress testing, long-running sessions.', lane:'product', phase:'E4', due:'2027-02-28', priority:'P1', status:'todo', estimate:'2 дня'},
  {id:'P038', title:'Security audit', description:'Penetration testing, vulnerability scanning, code review, OWASP checklist.', lane:'product', phase:'E4', due:'2027-03-02', priority:'P0', status:'todo', estimate:'3 дня'},
  {id:'P038a', title:'Исправить SSRF уязвимость в webhook фоновых задач', description:'Создать модуль проверки публичных адресов, блокировать внутренние диапазоны, защита от DNS rebinding. Реализован public-webhook.mjs с тестами.', lane:'product', phase:'E4', due:'2026-11-29', priority:'P0', status:'done', estimate:'4 часа'},
  {id:'P038b', title:'Исправить TLS enforcement для desktop API URLs', description:'HTTP только для localhost/127.0.0.1, произвольные IP требуют HTTPS. Обновлен desktop/main.cjs.', lane:'product', phase:'E4', due:'2026-11-29', priority:'P0', status:'done', estimate:'1 час'},
  {id:'P038c', title:'Исправить падающие тесты (worker stats, image pricing)', description:'Обновить устаревшие моки после security-правок. 2 из 6 тестов падают.', lane:'product', phase:'E4', due:'2026-11-30', priority:'P1', status:'todo', estimate:'2 часа'},
  {id:'P038d', title:'Закоммитить security fixes и deployment improvements', description:'Создать коммит с SSRF fix, TLS enforcement, Caddyfile, compose.yaml, deploy-vps.sh updates. Изменения в staged.', lane:'product', phase:'E4', due:'2026-11-29', priority:'P0', status:'todo', estimate:'30 мин'},
  
  // 4.3 Beta тестирование
  {id:'P039', title:'Closed beta программа', description:'Расширение пилота, 50-100 пользователей, сбор feedback, bug reporting system.', lane:'growth', phase:'E4', due:'2027-03-03', priority:'P1', status:'todo', estimate:'5 дней'},
  
  // === Этап 5: Документация ===
  
  // 5.1 Пользовательская документация
  {id:'P040', title:'Getting Started Guide', description:'Installation instructions, first project setup, basic workflows.', lane:'content', phase:'E5', due:'2027-03-07', priority:'P0', status:'todo', estimate:'2 дня'},
  {id:'P041', title:'User Manual', description:'Detailed feature descriptions, screenshots и видео, FAQ section, troubleshooting.', lane:'content', phase:'E5', due:'2027-03-11', priority:'P0', status:'todo', estimate:'4 дня'},
  {id:'P042', title:'Video tutorials', description:'YouTube channel, quick start videos, advanced features.', lane:'content', phase:'E5', due:'2027-03-14', priority:'P1', status:'todo', estimate:'3 дня'},
  
  // 5.2 Техническая документация
  {id:'P043', title:'API Documentation', description:'OpenAPI/Swagger spec, authentication guide, rate limits, examples.', lane:'product', phase:'E5', due:'2027-03-15', priority:'P1', status:'todo', estimate:'2 дня'},
  
  // 5.3 Юридическая документация
  {id:'P044', title:'Terms of Service', description:'User rights и responsibilities, service availability, acceptable use policy.', lane:'product', phase:'E5', due:'2027-03-16', priority:'P0', status:'todo', estimate:'2 дня'},
  {id:'P045', title:'Privacy Policy', description:'Data collection и usage, third-party services, GDPR compliance, user data deletion.', lane:'product', phase:'E5', due:'2027-03-17', priority:'P0', status:'todo', estimate:'2 дня'},
  {id:'P046', title:'Cookie Policy и Refund Policy', description:'Cookie usage, возвраты и отмены.', lane:'product', phase:'E5', due:'2027-03-17', priority:'P1', status:'todo', estimate:'1 день'},
  
  // === Этап 6: Маркетинг и дистрибуция ===
  
  // 6.1 Branding
  {id:'P047', title:'Website/Landing page', description:'Product description, features showcase, pricing, download links, blog.', lane:'growth', phase:'E6', due:'2027-03-24', priority:'P0', status:'todo', estimate:'5 дней'},
  {id:'P048', title:'Marketing materials', description:'Product screenshots, demo videos, case studies, press kit.', lane:'growth', phase:'E6', due:'2027-03-28', priority:'P1', status:'todo', estimate:'3 дня'},
  
  // 6.2 Дистрибуция
  {id:'P049', title:'Download channels setup', description:'Official website, GitHub Releases, Homebrew cask, Snap/Flatpak.', lane:'product', phase:'E6', due:'2027-03-31', priority:'P0', status:'todo', estimate:'2 дня'},
  
  // 6.3 Community и поддержка
  {id:'P050', title:'Support channels', description:'Email support, Discord/Slack community, GitHub Discussions, documentation website.', lane:'growth', phase:'E6', due:'2027-04-03', priority:'P0', status:'todo', estimate:'2 дня'},
  {id:'P051', title:'Social media presence', description:'Twitter/X account, LinkedIn company page, подготовка к Product Hunt launch.', lane:'growth', phase:'E6', due:'2027-04-05', priority:'P1', status:'todo', estimate:'2 дня'},
  
  // 6.4 Launch plan
  {id:'P052', title:'Launch plan и материалы', description:'Press release, Product Hunt submission, social media campaign, early adopter incentives.', lane:'growth', phase:'E6', due:'2027-04-07', priority:'P1', status:'todo', estimate:'2 дня'},
  
  // === Этап 7: Юридические и финансы ===
  
  // 7.1 Юридическая структура
  {id:'P053', title:'Company registration', description:'LLC/Corporation formation, business bank account, tax registration.', lane:'product', phase:'E7', due:'2027-03-25', priority:'P0', status:'todo', estimate:'5 дней'},
  {id:'P054', title:'Licenses и compliance', description:'Software license choice, export compliance, data protection registration.', lane:'product', phase:'E7', due:'2027-03-28', priority:'P1', status:'todo', estimate:'2 дня'},
  
  // 7.2 Финансы
  {id:'P055', title:'Pricing strategy', description:'Competitive analysis, cost calculation, profit margins, promotional pricing.', lane:'growth', phase:'E7', due:'2027-03-31', priority:'P0', status:'todo', estimate:'2 дня'},
  {id:'P056', title:'Accounting setup', description:'Accounting software (QuickBooks/Xero), invoice generation, tax tracking.', lane:'product', phase:'E7', due:'2027-04-04', priority:'P1', status:'todo', estimate:'2 дня'},
  {id:'P057', title:'Insurance', description:'Cyber liability insurance, professional liability.', lane:'product', phase:'E7', due:'2027-04-07', priority:'P2', status:'todo', estimate:'2 дня'},
  
  // === Этап 8: Публичный релиз ===
  
  {id:'P058', title:'Soft launch', description:'Announced только existing pilot users, limited public access, monitor stability.', lane:'growth', phase:'E8', due:'2027-04-10', priority:'P0', status:'todo', estimate:'2 дня'},
  {id:'P059', title:'Public launch', description:'Press release, Product Hunt launch, social media campaign.', lane:'growth', phase:'E8', due:'2027-04-12', priority:'P0', status:'todo', estimate:'2 дня'},
  {id:'P060', title:'Мониторинг и поддержка первых пользователей', description:'24/7 monitoring, быстрая реакция на баги, сбор feedback.', lane:'product', phase:'E8', due:'2027-04-15', priority:'P0', status:'todo', estimate:'3 дня'},
  {id:'P061', title:'Post-launch retrospective', description:'Анализ метрик, что работает, что нужно улучшить, планирование следующих итераций.', lane:'product', phase:'E8', due:'2027-04-15', priority:'P1', status:'todo', estimate:'1 день'}
];

const content = [
  // Видео контент для запуска
  {id:'YT001', title:'Nimbus Console — первый взгляд', description:'Обзор приложения, основные возможности, демонстрация работы с проектом.', type:'Видео', status:'idea', due:'2027-03-20', url:''},
  {id:'YT002', title:'Как установить и настроить Nimbus', description:'Getting started guide в видео формате, от установки до первого проекта.', type:'Видео', status:'idea', due:'2027-03-27', url:''},
  {id:'YT003', title:'Работа с background tasks в Nimbus', description:'Демонстрация запуска фоновых задач, мониторинг прогресса, работа с результатами.', type:'Видео', status:'idea', due:'2027-04-03', url:''},
  {id:'YT004', title:'5 tips для эффективной работы с AI-кодингом', description:'Лучшие практики, shortcuts, продуктивность.', type:'Видео', status:'idea', due:'2027-04-10', url:''},
  
  // Shorts для продвижения
  {id:'SH001', title:'Nimbus за 60 секунд', description:'Быстрый overview что это и зачем.', type:'Shorts', status:'idea', due:'2027-03-22', url:''},
  {id:'SH002', title:'От идеи до кода за минуты', description:'Демо быстрого прототипирования с помощью Nimbus.', type:'Shorts', status:'idea', due:'2027-03-29', url:''},
  {id:'SH003', title:'Безопасная работа с проектами', description:'Как Nimbus защищает ваши данные и код.', type:'Shorts', status:'idea', due:'2027-04-05', url:''},
  {id:'SH004', title:'До и после: кодинг с AI', description:'Сравнение работы без и с AI-ассистентом.', type:'Shorts', status:'idea', due:'2027-04-12', url:''},
  
  // Post-launch контент
  {id:'YT005', title:'Case study: реальный проект на Nimbus', description:'Детальный разбор разработки проекта от начала до конца.', type:'Видео', status:'idea', due:'2027-04-20', url:''},
  {id:'YT006', title:'Что нового в Nimbus 1.1', description:'Обзор обновлений и новых функций после релиза.', type:'Видео', status:'idea', due:'2027-05-01', url:''}
];

// Экспорт для использования в tracker
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { phases, tasks, content };
}
