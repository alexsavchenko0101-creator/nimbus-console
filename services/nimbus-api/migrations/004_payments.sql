-- Таблица платежей через СБП (Cashera)
CREATE TABLE IF NOT EXISTS nimbus_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES nimbus_users(id) ON DELETE CASCADE,
  payment_id TEXT NOT NULL, -- ID платежа в Cashera
  order_id TEXT NOT NULL UNIQUE, -- Наш внутренний ID заказа
  amount_kopecks INTEGER NOT NULL CHECK (amount_kopecks >= 100 AND amount_kopecks <= 50000000),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'failed', 'cancelled')),
  qr_url TEXT,
  qr_data TEXT,
  metadata JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  CONSTRAINT valid_completion CHECK (
    (status = 'completed' AND completed_at IS NOT NULL) OR
    (status != 'completed' AND completed_at IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_nimbus_payments_user ON nimbus_payments(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_nimbus_payments_status ON nimbus_payments(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_nimbus_payments_order ON nimbus_payments(order_id);
CREATE INDEX IF NOT EXISTS idx_nimbus_payments_payment_id ON nimbus_payments(payment_id);

-- Добавить тип записи в ledger для платежей
-- (уже есть 'credit', но добавим специфичный для автоматических платежей)
COMMENT ON COLUMN nimbus_wallet_ledger.entry_type IS 'credit (manual by owner), model_charge, model_refund, model_adjustment, payment_topup (automatic from payment system)';
