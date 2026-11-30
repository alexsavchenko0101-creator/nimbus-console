-- Enhanced session security: IP binding, User-Agent tracking, activity monitoring

-- Add session ID for easier management
ALTER TABLE nimbus_sessions 
  ADD COLUMN IF NOT EXISTS id UUID DEFAULT gen_random_uuid() UNIQUE;

-- Add security columns
ALTER TABLE nimbus_sessions 
  ADD COLUMN IF NOT EXISTS ip_address TEXT,
  ADD COLUMN IF NOT EXISTS user_agent TEXT,
  ADD COLUMN IF NOT EXISTS last_activity_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS rotated_at TIMESTAMPTZ;

-- Index for cleaning up inactive sessions
CREATE INDEX IF NOT EXISTS nimbus_sessions_last_activity_idx 
  ON nimbus_sessions (last_activity_at) 
  WHERE expires_at > now();

-- Index for user session management
CREATE INDEX IF NOT EXISTS nimbus_sessions_user_created_idx 
  ON nimbus_sessions (user_id, created_at DESC);

-- Function to clean up inactive sessions (can be run as a cron job)
CREATE OR REPLACE FUNCTION cleanup_inactive_sessions()
RETURNS void AS $$
BEGIN
  -- Delete sessions inactive for more than 90 days
  DELETE FROM nimbus_sessions 
    WHERE last_activity_at < now() - INTERVAL '90 days';
  
  -- Delete expired sessions older than 7 days
  DELETE FROM nimbus_sessions 
    WHERE expires_at < now() - INTERVAL '7 days';
END;
$$ LANGUAGE plpgsql;
