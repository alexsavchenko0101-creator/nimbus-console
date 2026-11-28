ALTER TABLE nimbus_background_jobs
  ADD COLUMN IF NOT EXISTS project_id UUID NOT NULL DEFAULT gen_random_uuid();

ALTER TABLE nimbus_background_jobs
  ALTER COLUMN project_id DROP DEFAULT;

CREATE INDEX IF NOT EXISTS nimbus_background_jobs_user_project_idx
  ON nimbus_background_jobs (user_id, project_id, created_at DESC);
