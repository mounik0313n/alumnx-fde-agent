-- Hashed cache and login throttling. Applied by `npm run db:migrate`. Safe to re-run.

-- Small key/value cache. Keys are hashes, never raw input:
--   profile:v1:<sha256 of the cleaned resume text>   -> the skills profile (7 days)
--   mcp:v1:<tool>:<sha256 of the arguments>           -> the portal's answer (15 minutes)
CREATE TABLE IF NOT EXISTS core.cache (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cache_expires_idx ON core.cache (expires_at);

-- Failed login attempts per client. The IP is stored only as an HMAC with the server secret.
CREATE TABLE IF NOT EXISTS core.login_attempts (
  ip_hash  text PRIMARY KEY,
  failures int NOT NULL DEFAULT 0,
  first_at timestamptz NOT NULL DEFAULT now()
);
