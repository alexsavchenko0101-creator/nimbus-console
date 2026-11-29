-- Add fields for monitoring, logging, notifications, and resource management

ALTER TABLE nimbus_background_jobs
  ADD COLUMN IF NOT EXISTS execution_log JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS webhook_url TEXT,
  ADD COLUMN IF NOT EXISTS webhook_sent BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS priority INTEGER NOT NULL DEFAULT 0 CHECK (priority >= 0 AND priority <= 10),
  ADD COLUMN IF NOT EXISTS result_downloaded BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS last_heartbeat TIMESTAMPTZ;

-- Add constraints for webhook URL
ALTER TABLE nimbus_background_jobs
  ADD CONSTRAINT nimbus_background_jobs_webhook_url_check
  CHECK (webhook_url IS NULL OR (char_length(webhook_url) BETWEEN 10 AND 500 AND webhook_url ~ '^https?://'));

-- Update queue index to include priority
DROP INDEX IF EXISTS nimbus_background_jobs_queue_idx;
CREATE INDEX nimbus_background_jobs_queue_idx
  ON nimbus_background_jobs (priority DESC, created_at) WHERE status = 'pending';

-- Index for running jobs with heartbeat monitoring
CREATE INDEX IF NOT EXISTS nimbus_background_jobs_running_idx
  ON nimbus_background_jobs (last_heartbeat) WHERE status = 'running';

-- Add worker statistics table
CREATE TABLE IF NOT EXISTS nimbus_background_worker_stats (
  worker_id UUID PRIMARY KEY,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_heartbeat TIMESTAMPTZ NOT NULL DEFAULT now(),
  jobs_completed INTEGER NOT NULL DEFAULT 0,
  jobs_failed INTEGER NOT NULL DEFAULT 0,
  total_steps_executed INTEGER NOT NULL DEFAULT 0,
  total_tokens_used BIGINT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true
);

CREATE INDEX IF NOT EXISTS nimbus_background_worker_stats_active_idx
  ON nimbus_background_worker_stats (is_active, last_heartbeat DESC);

-- Add job execution events table for detailed logging
CREATE TABLE IF NOT EXISTS nimbus_background_job_events (
  id BIGSERIAL PRIMARY KEY,
  job_id UUID NOT NULL REFERENCES nimbus_background_jobs(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN ('started', 'step', 'tool_call', 'error', 'completed', 'cancelled', 'heartbeat')),
  message TEXT NOT NULL,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS nimbus_background_job_events_job_idx
  ON nimbus_background_job_events (job_id, created_at DESC);

-- Index for cleanup queries (old events)
CREATE INDEX IF NOT EXISTS nimbus_background_job_events_created_at_idx
  ON nimbus_background_job_events (created_at);


