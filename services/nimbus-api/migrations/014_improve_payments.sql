-- Расширение платежной системы: дополнительные поля и улучшения

-- Добавить поля для расширенного отслеживания статусов
ALTER TABLE nimbus_payments 
  ADD COLUMN IF NOT EXISTS provider TEXT DEFAULT 'cashera_sbp',
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS failed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS error_message TEXT,
  ADD COLUMN IF NOT EXISTS webhook_received_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_status_check_at TIMESTAMPTZ;

-- Обновить constraint для статусов - добавить expired
ALTER TABLE nimbus_payments DROP CONSTRAINT IF EXISTS nimbus_payments_status_check;
ALTER TABLE nimbus_payments 
  ADD CONSTRAINT nimbus_payments_status_check 
  CHECK (status IN ('pending', 'completed', 'failed', 'cancelled', 'expired'));

-- Удалить старый constraint для completed_at и добавить более гибкий
ALTER TABLE nimbus_payments DROP CONSTRAINT IF EXISTS valid_completion;

-- Новые constraints для timestamp полей
ALTER TABLE nimbus_payments 
  ADD CONSTRAINT valid_status_timestamps CHECK (
    (status = 'completed' AND completed_at IS NOT NULL) OR
    (status = 'failed' AND failed_at IS NOT NULL) OR
    (status = 'cancelled' AND cancelled_at IS NOT NULL) OR
    (status IN ('pending', 'expired'))
  );

-- Индексы для новых полей
CREATE INDEX IF NOT EXISTS idx_nimbus_payments_provider ON nimbus_payments(provider);
CREATE INDEX IF NOT EXISTS idx_nimbus_payments_expires ON nimbus_payments(expires_at) WHERE status = 'pending';

-- Комментарии для документации
COMMENT ON COLUMN nimbus_payments.provider IS 'Платежный провайдер: cashera_sbp, stripe, yookassa, manual';
COMMENT ON COLUMN nimbus_payments.expires_at IS 'Время истечения платежа (обычно 15-30 минут)';
COMMENT ON COLUMN nimbus_payments.failed_at IS 'Время когда платеж был помечен как failed';
COMMENT ON COLUMN nimbus_payments.cancelled_at IS 'Время отмены платежа';
COMMENT ON COLUMN nimbus_payments.error_message IS 'Описание ошибки для failed платежей';
COMMENT ON COLUMN nimbus_payments.webhook_received_at IS 'Время получения webhook от провайдера';
COMMENT ON COLUMN nimbus_payments.last_status_check_at IS 'Последняя проверка статуса у провайдера';
