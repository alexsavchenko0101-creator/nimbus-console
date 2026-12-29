# Варианты тарифных планов Nimbus

## Текущее состояние
- **nimbus-identity.mjs:** реализован предоплаченный баланс (balance_kopecks, wallet ledger, резервирование)
- **nimbus-api.mjs:** тарификация моделей (kopecks per million tokens, image pricing)
- **Модель:** pay-as-you-go с предоплатой, без подписок и пробных периодов

## Варианты внедрения тарифных планов

### Вариант 1: Гибридная модель (рекомендуется)
**Описание:** Комбинация подписок с базовыми лимитами и pay-as-you-go для превышений

**Тарифы:**
- **Free (Trial):** 14 дней, 50 000 входящих токенов, только модели до claude-3-haiku
- **Starter:** 990 ₽/месяц, 2M входящих токенов, все модели кроме Claude Opus
- **Pro:** 2 990 ₽/месяц, 10M входящих токенов, все модели включая Opus
- **Pay-as-you-go:** Без подписки, тарификация как сейчас, пополнение от 500 ₽

**Превышение лимитов:** автоматическое списание по текущим тарифам модели (inputKopecksPerMillion)

**Схема БД:**
```sql
-- Добавить в migrations/
CREATE TABLE nimbus_subscription_plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  price_kopecks INTEGER NOT NULL,
  billing_period_days INTEGER NOT NULL,
  monthly_input_tokens BIGINT,
  monthly_output_tokens BIGINT,
  allowed_models TEXT[], -- NULL = все модели
  created_at TIMESTAMP DEFAULT now()
);

CREATE TABLE nimbus_user_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES nimbus_users(id) ON DELETE CASCADE,
  plan_id TEXT REFERENCES nimbus_subscription_plans(id),
  status TEXT NOT NULL CHECK(status IN ('active', 'trial', 'cancelled', 'expired')),
  current_period_start TIMESTAMP NOT NULL,
  current_period_end TIMESTAMP NOT NULL,
  tokens_used_input BIGINT DEFAULT 0,
  tokens_used_output BIGINT DEFAULT 0,
  trial_ends_at TIMESTAMP,
  created_at TIMESTAMP DEFAULT now(),
  UNIQUE(user_id)
);

CREATE INDEX idx_user_subs_status ON nimbus_user_subscriptions(user_id, status);
CREATE INDEX idx_trial_expiry ON nimbus_user_subscriptions(trial_ends_at) WHERE trial_ends_at IS NOT NULL;
```

**Преимущества:**
- Предсказуемый доход от подписок
- Trial привлекает новых пользователей без кредитной карты
- Пользователи могут выбрать оптимальную модель
- Плавный переход: существующий баланс работает как раньше

**Недостатки:**
- Сложность реализации (счётчики лимитов, сброс периодов)
- Нужна автоматическая оплата через Cashera или Stripe
- Усложнение биллинга в nimbus-identity.mjs

---

### Вариант 2: Только Pay-as-you-go с уровнями скидок
**Описание:** Текущая модель предоплаты + volume discounts + короткий trial

**Тарифы:**
- **Trial:** 100 ₽ на счету при регистрации (разовый грант), 7 дней на использование
- **Standard:** обычные тарифы моделей (как сейчас)
- **Volume 10K:** скидка 10% при пополнении ≥10 000 ₽
- **Volume 50K:** скидка 20% при пополнении ≥50 000 ₽

**Схема БД:**
```sql
-- Добавить в migrations/
ALTER TABLE nimbus_users ADD COLUMN trial_granted BOOLEAN DEFAULT FALSE;
ALTER TABLE nimbus_users ADD COLUMN trial_expires_at TIMESTAMP;
ALTER TABLE nimbus_users ADD COLUMN discount_tier TEXT CHECK(discount_tier IN ('standard', 'volume_10k', 'volume_50k'));

CREATE TABLE nimbus_pricing_tiers (
  tier TEXT PRIMARY KEY,
  min_topup_kopecks INTEGER NOT NULL,
  discount_percent INTEGER NOT NULL CHECK(discount_percent >= 0 AND discount_percent <= 50)
);

INSERT INTO nimbus_pricing_tiers VALUES 
  ('standard', 0, 0),
  ('volume_10k', 1000000, 10),
  ('volume_50k', 5000000, 20);
```

**Преимущества:**
- Минимальные изменения в текущей архитектуре
- Простой trial без recurring payments
- Пользователи контролируют расход
- Нет сложности с лимитами подписки

**Недостатки:**
- Непредсказуемый доход (нет recurring)
- Trial только для новых пользователей
- Скидки снижают margin

---

### Вариант 3: Строгие подписки без превышений
**Описание:** Фиксированные тарифы с жёсткими лимитами, отключение при превышении

**Тарифы:**
- **Free Trial:** 14 дней, 50K токенов, только haiku/sonnet
- **Basic:** 490 ₽/месяц, 1M токенов/месяц, haiku + sonnet
- **Professional:** 1 990 ₽/месяц, 5M токенов/месяц, все модели
- **Enterprise:** 9 990 ₽/месяц, 30M токенов/месяц, все модели + приоритет

**При превышении:** блокировка до следующего периода или предложение upgrade

**Схема БД:**
```sql
-- Аналогична Варианту 1, но без овердрафта
CREATE TABLE nimbus_subscription_plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  price_kopecks INTEGER NOT NULL,
  monthly_input_tokens BIGINT NOT NULL,
  monthly_output_tokens BIGINT NOT NULL,
  allowed_models TEXT[] NOT NULL
);

CREATE TABLE nimbus_user_subscriptions (
  user_id UUID PRIMARY KEY REFERENCES nimbus_users(id),
  plan_id TEXT REFERENCES nimbus_subscription_plans(id),
  status TEXT NOT NULL CHECK(status IN ('active', 'trial', 'suspended', 'cancelled')),
  period_start TIMESTAMP NOT NULL,
  period_end TIMESTAMP NOT NULL,
  tokens_used_input BIGINT DEFAULT 0,
  tokens_used_output BIGINT DEFAULT 0,
  trial_ends_at TIMESTAMP
);

-- Удалить nimbus_wallets или сделать read-only для старых пользователей
```

**Преимущества:**
- Максимально предсказуемый доход
- Простое понимание для пользователей
- Защита от неожиданных трат
- Мотивация upgrade

**Недостатки:**
- Негибко: блокировка при превышении раздражает
- Полная переработка billing логики
- Несовместимо с текущим балансом
- Нужна миграция существующих пользователей

---

## Рекомендация

**Вариант 1 (Гибридная модель)** оптимален для роста:
- Trial снижает барьер входа
- Подписки дают recurring revenue
- Pay-as-you-go сохраняется для гибкости
- Совместим с текущей реализацией баланса

## Следующие шаги после выбора варианта

1. **SQL migration:** создать таблицы планов и подписок
2. **nimbus-identity.mjs:** добавить методы управления подписками (subscribe, checkLimits, resetPeriod)
3. **nimbus-api.mjs:** интегрировать проверку лимитов перед relay к APINET
4. **Background job:** ежедневная задача для сброса счётчиков и продления периодов
5. **API endpoints:** `/subscription/plans`, `/subscription/subscribe`, `/subscription/status`
6. **Frontend:** UI для выбора плана (не в текущем репозитории)

---

## Решение владельца

**Выберите один из вариантов (1, 2 или 3) и укажите:**
- Конкретные цены и лимиты (если отличаются от предложенных)
- Нужен ли trial период и на каких условиях
- Способ оплаты подписок (Cashera webhook, manual admin grant, другое)
- Поведение при превышении лимитов (блокировка, овердрафт, уведомление)

После получения решения будет реализована выбранная модель.
