-- Real accounts: scrypt password hashes, roles, disable switch. Applied by `npm run db:migrate`. Safe to re-run.
ALTER TABLE core.users ADD COLUMN IF NOT EXISTS password_hash text;
ALTER TABLE core.users ADD COLUMN IF NOT EXISTS disabled boolean NOT NULL DEFAULT false;
ALTER TABLE core.users ADD COLUMN IF NOT EXISTS last_login_at timestamptz;
