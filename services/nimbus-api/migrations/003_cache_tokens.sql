-- Add cache token tracking to model reservations
ALTER TABLE nimbus_model_reservations
  ADD COLUMN IF NOT EXISTS actual_cache_creation_input_tokens BIGINT,
  ADD COLUMN IF NOT EXISTS actual_cache_read_input_tokens BIGINT;

COMMENT ON COLUMN nimbus_model_reservations.actual_cache_creation_input_tokens IS 'Tokens written to prompt cache (APINET usage.cache_creation_input_tokens)';
COMMENT ON COLUMN nimbus_model_reservations.actual_cache_read_input_tokens IS 'Tokens read from prompt cache (APINET usage.cache_read_input_tokens)';
