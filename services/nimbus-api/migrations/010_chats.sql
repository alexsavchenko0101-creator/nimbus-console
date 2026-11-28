-- Chat storage for Nimbus Console
-- Users can store their chat history in the cloud

CREATE TABLE IF NOT EXISTS nimbus_chats (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES nimbus_users(id) ON DELETE CASCADE,
  project_id TEXT,
  profile_id TEXT,
  title TEXT NOT NULL DEFAULT 'Новый чат',
  model TEXT NOT NULL DEFAULT 'claude-sonnet-5-5',
  permission_mode TEXT NOT NULL DEFAULT 'auto' CHECK (permission_mode IN ('auto', 'plan', 'acceptEdits')),
  remote_session_id TEXT,
  api_messages JSONB NOT NULL DEFAULT '[]'::jsonb,
  messages JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_nimbus_chats_user_id ON nimbus_chats(user_id);
CREATE INDEX IF NOT EXISTS idx_nimbus_chats_project_id ON nimbus_chats(user_id, project_id) WHERE project_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_nimbus_chats_updated_at ON nimbus_chats(user_id, updated_at DESC);

-- Limit chats per user
CREATE OR REPLACE FUNCTION check_user_chat_limit()
RETURNS TRIGGER AS $$
BEGIN
  IF (SELECT COUNT(*) FROM nimbus_chats WHERE user_id = NEW.user_id) >= 200 THEN
    RAISE EXCEPTION 'User has reached the maximum of 200 chats';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS enforce_chat_limit ON nimbus_chats;
CREATE TRIGGER enforce_chat_limit
  BEFORE INSERT ON nimbus_chats
  FOR EACH ROW
  EXECUTE FUNCTION check_user_chat_limit();

-- Auto-update updated_at
CREATE OR REPLACE FUNCTION update_chat_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS update_chat_updated_at ON nimbus_chats;
CREATE TRIGGER update_chat_updated_at
  BEFORE UPDATE ON nimbus_chats
  FOR EACH ROW
  EXECUTE FUNCTION update_chat_timestamp();
