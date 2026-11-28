CREATE TABLE IF NOT EXISTS nimbus_model_rates (
  model_id TEXT PRIMARY KEY
    CHECK (char_length(model_id) BETWEEN 1 AND 120)
    CHECK (model_id ~ '^[a-zA-Z0-9._-]+(/[a-zA-Z0-9._-]+)*$'),
  input_kopecks_per_million INTEGER
    CHECK (input_kopecks_per_million IS NULL OR input_kopecks_per_million BETWEEN 1 AND 1000000000),
  output_kopecks_per_million INTEGER
    CHECK (output_kopecks_per_million IS NULL OR output_kopecks_per_million BETWEEN 1 AND 1000000000),
  enabled BOOLEAN NOT NULL DEFAULT false,
  updated_by UUID REFERENCES nimbus_users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (
    (input_kopecks_per_million IS NULL AND output_kopecks_per_million IS NULL)
    OR (input_kopecks_per_million IS NOT NULL AND output_kopecks_per_million IS NOT NULL)
  ),
  CHECK (
    NOT enabled
    OR (input_kopecks_per_million IS NOT NULL AND output_kopecks_per_million IS NOT NULL)
  )
);
