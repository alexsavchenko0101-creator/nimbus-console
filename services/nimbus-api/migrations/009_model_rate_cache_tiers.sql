ALTER TABLE nimbus_model_rates
  ADD COLUMN IF NOT EXISTS cache_write_5m_kopecks_per_million INTEGER
    CHECK (cache_write_5m_kopecks_per_million IS NULL OR cache_write_5m_kopecks_per_million BETWEEN 1 AND 1000000000),
  ADD COLUMN IF NOT EXISTS cache_write_1h_kopecks_per_million INTEGER
    CHECK (cache_write_1h_kopecks_per_million IS NULL OR cache_write_1h_kopecks_per_million BETWEEN 1 AND 1000000000),
  ADD COLUMN IF NOT EXISTS cache_read_kopecks_per_million INTEGER
    CHECK (cache_read_kopecks_per_million IS NULL OR cache_read_kopecks_per_million BETWEEN 1 AND 1000000000);

ALTER TABLE nimbus_model_reservations
  ADD COLUMN IF NOT EXISTS actual_cache_creation_5m_input_tokens BIGINT
    CHECK (actual_cache_creation_5m_input_tokens IS NULL OR actual_cache_creation_5m_input_tokens BETWEEN 0 AND 2000000),
  ADD COLUMN IF NOT EXISTS actual_cache_creation_1h_input_tokens BIGINT
    CHECK (actual_cache_creation_1h_input_tokens IS NULL OR actual_cache_creation_1h_input_tokens BETWEEN 0 AND 2000000);
