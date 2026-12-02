-- Project task trackers for Nimbus Console
-- Users can track tasks, milestones and progress for each project

CREATE TABLE IF NOT EXISTS project_trackers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES nimbus_users(id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  data JSONB NOT NULL DEFAULT '{"milestones":[]}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, project_id)
);

CREATE INDEX IF NOT EXISTS idx_project_trackers_user_id ON project_trackers(user_id);
CREATE INDEX IF NOT EXISTS idx_project_trackers_project_id ON project_trackers(user_id, project_id);
CREATE INDEX IF NOT EXISTS idx_project_trackers_updated_at ON project_trackers(user_id, updated_at DESC);

-- Auto-update updated_at
CREATE OR REPLACE FUNCTION update_tracker_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_tracker_updated_at ON project_trackers;
CREATE TRIGGER update_tracker_updated_at
  BEFORE UPDATE ON project_trackers
  FOR EACH ROW
  EXECUTE FUNCTION update_tracker_timestamp();

-- Limit trackers per user (one per project, but max 100 projects)
CREATE OR REPLACE FUNCTION check_user_tracker_limit()
RETURNS TRIGGER AS $$
BEGIN
  IF (SELECT COUNT(*) FROM project_trackers WHERE user_id = NEW.user_id) >= 100 THEN
    RAISE EXCEPTION 'User has reached the maximum of 100 project trackers';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS enforce_tracker_limit ON project_trackers;
CREATE TRIGGER enforce_tracker_limit
  BEFORE INSERT ON project_trackers
  FOR EACH ROW
  EXECUTE FUNCTION check_user_tracker_limit();
