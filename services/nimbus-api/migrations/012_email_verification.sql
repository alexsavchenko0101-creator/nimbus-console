-- Email verification and password reset tokens

CREATE TABLE IF NOT EXISTS nimbus_email_verification_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES nimbus_users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS nimbus_email_verification_tokens_user_idx 
  ON nimbus_email_verification_tokens (user_id);

CREATE INDEX IF NOT EXISTS nimbus_email_verification_tokens_expires_idx 
  ON nimbus_email_verification_tokens (expires_at) 
  WHERE used_at IS NULL;

CREATE TABLE IF NOT EXISTS nimbus_password_reset_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES nimbus_users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS nimbus_password_reset_tokens_user_idx 
  ON nimbus_password_reset_tokens (user_id);

CREATE INDEX IF NOT EXISTS nimbus_password_reset_tokens_expires_idx 
  ON nimbus_password_reset_tokens (expires_at) 
  WHERE used_at IS NULL;

-- Add email_verified flag to users table
ALTER TABLE nimbus_users 
  ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT false;

-- Existing users are considered verified (backward compatibility)
UPDATE nimbus_users SET email_verified = true WHERE email_verified = false;

-- Clean up expired tokens periodically (can be run as a cron job)
CREATE OR REPLACE FUNCTION cleanup_expired_tokens()
RETURNS void AS $$
BEGIN
  DELETE FROM nimbus_email_verification_tokens 
    WHERE expires_at < now() - INTERVAL '7 days';
  
  DELETE FROM nimbus_password_reset_tokens 
    WHERE expires_at < now() - INTERVAL '7 days';
END;
$$ LANGUAGE plpgsql;
