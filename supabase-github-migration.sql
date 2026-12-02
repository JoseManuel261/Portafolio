ALTER TABLE projects ADD COLUMN IF NOT EXISTS category TEXT;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS github_repo_id BIGINT UNIQUE;
ALTER TABLE projects ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 1000;

CREATE TABLE IF NOT EXISTS github_connections (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  github_user_id BIGINT,
  github_login TEXT,
  installation_id BIGINT,
  account_login TEXT,
  access_token_encrypted TEXT,
  refresh_token_encrypted TEXT,
  token_expires_at TIMESTAMPTZ,
  refresh_token_expires_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE github_connections ADD COLUMN IF NOT EXISTS github_user_id BIGINT;
ALTER TABLE github_connections ADD COLUMN IF NOT EXISTS github_login TEXT;
ALTER TABLE github_connections ADD COLUMN IF NOT EXISTS access_token_encrypted TEXT;
ALTER TABLE github_connections ADD COLUMN IF NOT EXISTS refresh_token_encrypted TEXT;
ALTER TABLE github_connections ADD COLUMN IF NOT EXISTS token_expires_at TIMESTAMPTZ;
ALTER TABLE github_connections ADD COLUMN IF NOT EXISTS refresh_token_expires_at TIMESTAMPTZ;
ALTER TABLE github_connections ALTER COLUMN installation_id DROP NOT NULL;
ALTER TABLE github_connections ALTER COLUMN account_login DROP NOT NULL;
ALTER TABLE github_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE github_connections FROM anon, authenticated;
GRANT ALL ON TABLE github_connections TO service_role;
