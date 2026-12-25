-- Keep the wallet journal schema aligned with the entries written by identity.
ALTER TABLE nimbus_wallet_ledger
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE nimbus_wallet_ledger
  DROP CONSTRAINT IF EXISTS nimbus_wallet_ledger_entry_type_check;

ALTER TABLE nimbus_wallet_ledger
  ADD CONSTRAINT nimbus_wallet_ledger_entry_type_check
  CHECK (entry_type IN (
    'invite_credit', 'admin_credit', 'payment_topup',
    'model_reserve', 'model_refund', 'model_adjustment'
  ));

COMMENT ON COLUMN nimbus_wallet_ledger.entry_type IS
  'Wallet journal event: invite_credit, admin_credit, payment_topup, model_reserve, model_refund, or model_adjustment.';
