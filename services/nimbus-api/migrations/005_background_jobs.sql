CREATE TABLE IF NOT EXISTS nimbus_background_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES nimbus_users(id) ON DELETE CASCADE,
  project_id UUID NOT NULL,
  project_name TEXT NOT NULL CHECK (char_length(project_name) BETWEEN 1 AND 100),
  model TEXT NOT NULL,
  prompt TEXT NOT NULL CHECK (char_length(prompt) BETWEEN 1 AND 8000),
  original_files JSONB NOT NULL CHECK (jsonb_typeof(original_files) = 'object'),
  workspace_files JSONB NOT NULL CHECK (jsonb_typeof(workspace_files) = 'object'),
  conversation JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'completed', 'limit_reached', 'budget_exhausted', 'insufficient_balance', 'failed', 'cancelled')),
  progress TEXT NOT NULL DEFAULT 'В очереди на VPS',
  steps_completed INTEGER NOT NULL DEFAULT 0 CHECK (steps_completed >= 0),
  max_steps INTEGER NOT NULL CHECK (max_steps BETWEEN 1 AND 40),
  max_runtime_seconds INTEGER NOT NULL CHECK (max_runtime_seconds BETWEEN 60 AND 7200),
  max_spend_kopecks INTEGER NOT NULL CHECK (max_spend_kopecks BETWEEN 100 AND 25000),
  spent_kopecks BIGINT NOT NULL DEFAULT 0 CHECK (spent_kopecks >= 0),
  summary TEXT NOT NULL DEFAULT '',
  error_message TEXT,
  cancel_requested BOOLEAN NOT NULL DEFAULT false,
  worker_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS nimbus_background_jobs_queue_idx
  ON nimbus_background_jobs (created_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS nimbus_background_jobs_user_idx
  ON nimbus_background_jobs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS nimbus_background_jobs_expiry_idx
  ON nimbus_background_jobs (expires_at);
