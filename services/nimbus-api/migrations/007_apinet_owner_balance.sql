ALTER TABLE nimbus_model_reservations
  ADD COLUMN IF NOT EXISTS billing_source TEXT NOT NULL DEFAULT 'nimbus'
  CHECK (billing_source IN ('nimbus', 'apinet'));

CREATE INDEX IF NOT EXISTS nimbus_model_reservations_apinet_pending_idx
  ON nimbus_model_reservations (user_id, status)
  WHERE billing_source = 'apinet' AND status IN ('reserved', 'unknown');
