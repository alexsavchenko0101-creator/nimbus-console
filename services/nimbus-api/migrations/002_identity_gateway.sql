CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS nimbus_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'member')),
  disabled_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS nimbus_wallets (
  user_id UUID PRIMARY KEY REFERENCES nimbus_users(id) ON DELETE CASCADE,
  currency CHAR(3) NOT NULL DEFAULT 'RUB' CHECK (currency = 'RUB'),
  balance_kopecks BIGINT NOT NULL DEFAULT 0 CHECK (balance_kopecks >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS nimbus_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash TEXT NOT NULL UNIQUE,
  initial_balance_kopecks BIGINT NOT NULL DEFAULT 0 CHECK (initial_balance_kopecks >= 0),
  created_by UUID NOT NULL REFERENCES nimbus_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  claimed_by UUID REFERENCES nimbus_users(id),
  claimed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS nimbus_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES nimbus_users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS nimbus_sessions_user_idx ON nimbus_sessions (user_id);

CREATE TABLE IF NOT EXISTS nimbus_model_reservations (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES nimbus_users(id) ON DELETE CASCADE,
  model TEXT NOT NULL,
  reserved_kopecks BIGINT NOT NULL CHECK (reserved_kopecks >= 0),
  input_reserved_tokens BIGINT NOT NULL CHECK (input_reserved_tokens >= 0),
  output_reserved_tokens BIGINT NOT NULL CHECK (output_reserved_tokens >= 0),
  status TEXT NOT NULL CHECK (status IN ('reserved', 'settled', 'released', 'unknown')),
  actual_input_tokens BIGINT,
  actual_output_tokens BIGINT,
  charged_kopecks BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  settled_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS nimbus_model_reservations_user_created_idx
  ON nimbus_model_reservations (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS nimbus_wallet_ledger (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES nimbus_users(id) ON DELETE CASCADE,
  actor_user_id UUID REFERENCES nimbus_users(id) ON DELETE SET NULL,
  amount_kopecks BIGINT NOT NULL CHECK (amount_kopecks <> 0),
  entry_type TEXT NOT NULL CHECK (entry_type IN ('invite_credit', 'admin_credit', 'model_reserve', 'model_refund', 'model_adjustment')),
  model TEXT,
  reservation_id UUID REFERENCES nimbus_model_reservations(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS nimbus_wallet_ledger_user_created_idx
  ON nimbus_wallet_ledger (user_id, created_at DESC);
