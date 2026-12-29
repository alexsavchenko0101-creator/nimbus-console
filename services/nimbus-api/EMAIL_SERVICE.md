# Email Service Integration (P001)

## Обзор

Nimbus API теперь поддерживает отправку транзакционных email через [Resend](https://resend.com) для:
- **Email-верификации** при регистрации
- **Восстановления пароля** через безопасные токены
- **Welcome emails** после успешной верификации

## Настройка

### 1. Получение API-ключа Resend

1. Зарегистрируйтесь на [resend.com](https://resend.com)
2. Создайте API ключ в настройках
3. Настройте домен для отправки (или используйте тестовый домен)

### 2. Переменные окружения

```bash
# Обязательные для работы email
RESEND_API_KEY=re_xxxxxxxxxxxxx

# Опциональные (используются значения по умолчанию)
NIMBUS_EMAIL_FROM="Nimbus <noreply@nimbus.dev>"
NIMBUS_APP_URL="https://195.208.119.207"
```

### 3. Применение миграции

```bash
psql $DATABASE_URL -f migrations/012_email_verification.sql
```

Миграция создаёт:
- `nimbus_email_verification_tokens` - токены верификации email
- `nimbus_password_reset_tokens` - токены восстановления пароля
- Поле `email_verified` в таблице `nimbus_users`
- Функцию `cleanup_expired_tokens()` для очистки старых токенов

## API Endpoints

### Регистрация (обновлено)

**POST** `/v1/auth/register`

Теперь автоматически отправляет email с токеном верификации.

```json
{
  "email": "user@example.com",
  "password": "SecurePassword123!"
}
```

**Response:**
```json
{
  "user": {
    "id": "uuid",
    "email": "user@example.com",
    "role": "member",
    "emailVerified": false
  },
  "accessToken": "...",
  "expiresAt": "2024-01-01T00:00:00Z"
}
```

### Верификация email

**POST** `/v1/auth/verify-email`

```json
{
  "token": "verification-token-from-email"
}
```

**Response:**
```json
{
  "success": true,
  "message": "Email успешно подтверждён."
}
```

После успешной верификации отправляется welcome email.

### Повторная отправка верификации

**POST** `/v1/auth/resend-verification`

Требует аутентификации. Rate limit: 3 письма в час.

**Headers:**
```
Authorization: Bearer {accessToken}
```

**Response:**
```json
{
  "success": true,
  "message": "Письмо с подтверждением отправлено.",
  "expiresAt": "2024-01-01T00:00:00Z"
}
```

### Запрос восстановления пароля

**POST** `/v1/auth/forgot-password`

```json
{
  "email": "user@example.com"
}
```

**Response:**
```json
{
  "success": true,
  "message": "Если аккаунт с таким email существует, на него будет отправлено письмо с инструкциями."
}
```

**Примечание:** Ответ всегда успешный для предотвращения перечисления email-адресов.

### Сброс пароля

**POST** `/v1/auth/reset-password`

```json
{
  "token": "reset-token-from-email",
  "newPassword": "NewSecurePassword123!"
}
```

**Response:**
```json
{
  "success": true,
  "message": "Пароль успешно изменён."
}
```

После успешного сброса все существующие сессии пользователя аннулируются.

## Безопасность

### Rate Limiting

- **Email verification**: максимум 3 письма в час на пользователя
- **Password reset**: максимум 3 запроса в час на пользователя
- **Auth endpoints**: общий rate limit на IP

### Защита от перечисления

- Запрос восстановления пароля всегда возвращает успех
- Email не отправляется для несуществующих аккаунтов
- Токены хешируются в БД (SHA-256)

### Время жизни токенов

- **Email verification**: 24 часа
- **Password reset**: 1 час
- Токены одноразовые (помечаются `used_at` после использования)

### Логирование событий безопасности

Все критичные действия логируются:
```javascript
logSecurityEvent('email_verified', { email: result.email });
logSecurityEvent('password_reset_success', { ip });
```

## Email Шаблоны

Все шаблоны адаптивны и поддерживают:
- Light/Dark mode
- Responsive design
- XSS-защиту через экранирование HTML
- Fallback для email-клиентов без CSS

### Верификация email

```
Subject: Подтвердите ваш email в Nimbus Console

- Кнопка с ссылкой верификации
- Fallback текстовая ссылка
- Срок действия: 24 часа
```

### Восстановление пароля

```
Subject: Восстановление пароля в Nimbus Console

- Кнопка для сброса пароля
- Fallback текстовая ссылка
- Срок действия: 1 час
- Предупреждение о безопасности
```

### Welcome email

```
Subject: Добро пожаловать в Nimbus Console

- Инструкции по началу работы
- Ссылки на загрузку клиента
- Контакты поддержки
```

## Тестирование

### Unit Tests

```bash
cd services/nimbus-api
node --test test/email-service.test.mjs
node --test test/email-verification.test.mjs
```

### Интеграционное тестирование

Без настроенного `RESEND_API_KEY`:
- Email-функции логируют в консоль
- Возвращают `success: false, reason: 'not_configured'`
- Регистрация и другие endpoints работают без отправки email

С настроенным ключом:
- Email отправляются реально
- Проверьте inbox и spam
- Используйте тестовый домен Resend для разработки

## Maintenance

### Очистка старых токенов

Запускайте периодически (например, через cron):

```sql
SELECT cleanup_expired_tokens();
```

Удаляет истёкшие токены старше 7 дней.

### Мониторинг

Следите за логами безопасности:
```bash
grep "\[SECURITY\]" logs/app.log | grep email
```

Events:
- `verification_email_sent`
- `email_verified`
- `password_reset_email_sent`
- `password_reset_success`

## Troubleshooting

### Email не приходят

1. Проверьте `RESEND_API_KEY`
2. Проверьте домен в Resend dashboard
3. Проверьте логи: `Email service not configured`
4. Проверьте spam/junk folder

### Токен истёк

- Verification: 24 часа, используйте resend
- Password reset: 1 час, запросите новый

### Rate limit

Подождите 1 час или используйте другой IP/аккаунт.

## Защищенные Endpoints (P002)

### Требование email-верификации

После выполнения P002 большинство функциональных endpoints API требуют подтверждённого email:

#### Endpoints с обязательной верификацией

- **Models**: `GET /v1/models`, `GET /v1/images/models`
- **Chat storage**: `GET/POST/PUT/DELETE /v1/chats`
- **AI requests**: `POST /v1/messages`, `POST /v1/images/generations`
- **Background jobs**: все endpoints `/v1/background-jobs/*`

#### Исключения

- **Owner** обходит требование верификации для всех endpoints
- **Публичные endpoints** (регистрация, логин, верификация) доступны без ограничений
- **Admin endpoints** (payments, invitations) требуют только роль owner

#### Поведение при неподтверждённом email

**Request:**
```bash
curl -H "Authorization: Bearer <unverified-token>" \
     https://api.nimbus.dev/v1/models
```

**Response:**
```json
HTTP/1.1 403 Forbidden
{
  "error": "Подтвердите email для использования этой функции. Проверьте почту или запросите новое письмо."
}
```

**Security log:**
```
[SECURITY] 2024-01-01T12:00:00.000Z - email_verification_required: 
  {"userId":"...", "email":"user@example.com"}
```

### Реализация

Middleware `requireEmailVerified` проверяет:
1. Роль пользователя (owner пропускается)
2. Флаг `emailVerified` в объекте `req.user`
3. При блокировке логирует security event

```javascript
const requireEmailVerified = (req, res, next) => {
  if (req.user?.role === 'owner') return next();
  
  if (!req.user?.emailVerified) {
    logSecurityEvent('email_verification_required', { 
      userId: req.user?.id, 
      email: req.user?.email 
    });
    return fail(res, 403, 'Подтвердите email...');
  }
  
  next();
};
```

## Следующие шаги (P003)

- [x] P001: Email-сервис интеграция
- [x] P002: Обязательная email-верификация при регистрации
- [ ] P003: UI для восстановления пароля в desktop клиенте

## Провайдеры

### Почему Resend?

- Простое API
- Хорошая доставляемость
- Бесплатный тариф: 100 emails/день
- Поддержка доменов
- React Email integration (опционально)

### Альтернативы

Код легко адаптировать под:
- **SendGrid**: замените URL и формат запроса
- **AWS SES**: используйте AWS SDK
- **Mailgun**: похожий REST API
