-- Alumnx assistant schema. Applied by `npm run db:migrate`. Safe to re-run.
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA IF NOT EXISTS raw;
CREATE SCHEMA IF NOT EXISTS core;
CREATE SCHEMA IF NOT EXISTS kb;

-- raw: append-only events (the outbox). Nothing personal: ids and counts only.
CREATE TABLE IF NOT EXISTS raw.events (
  id           bigserial PRIMARY KEY,
  type         text NOT NULL,
  payload      jsonb NOT NULL DEFAULT '{}',
  created_at   timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  attempts     int NOT NULL DEFAULT 0,
  last_error   text
);
CREATE INDEX IF NOT EXISTS events_pending ON raw.events (created_at) WHERE processed_at IS NULL;

-- core: transactional tables. The dashboard reads these live (ADR-010).
CREATE TABLE IF NOT EXISTS core.users (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username   text UNIQUE NOT NULL,
  role       text NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS core.conversations (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES core.users(id) ON DELETE CASCADE,
  title        text NOT NULL DEFAULT 'New chat',
  summary      text,
  summary_upto int NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS conv_user ON core.conversations (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS core.messages (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES core.conversations(id) ON DELETE CASCADE,
  role            text NOT NULL CHECK (role IN ('user','assistant')),
  content         text NOT NULL,
  category        text,
  citations       jsonb,
  jobs            jsonb,
  meta            jsonb NOT NULL DEFAULT '{}',
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS msg_conv ON core.messages (conversation_id, created_at);
CREATE INDEX IF NOT EXISTS msg_time ON core.messages (created_at);

-- One row per model call: stage, model, tokens and cost.
CREATE TABLE IF NOT EXISTS core.usage (
  id              bigserial PRIMARY KEY,
  user_id         uuid,
  conversation_id uuid,
  message_id      uuid,
  stage           text NOT NULL,
  model           text NOT NULL,
  input_tokens    int NOT NULL DEFAULT 0,
  output_tokens   int NOT NULL DEFAULT 0,
  thinking_tokens int NOT NULL DEFAULT 0,
  cost_usd        numeric(12,8) NOT NULL DEFAULT 0,
  latency_ms      int NOT NULL DEFAULT 0,
  ok              boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS usage_time ON core.usage (created_at);
CREATE INDEX IF NOT EXISTS usage_conv ON core.usage (conversation_id);
CREATE INDEX IF NOT EXISTS usage_msg ON core.usage (message_id);
CREATE INDEX IF NOT EXISTS usage_user_day ON core.usage (user_id, created_at);

-- Human provided rating, on an assistant message.
CREATE TABLE IF NOT EXISTS core.feedback (
  message_id uuid PRIMARY KEY REFERENCES core.messages(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL,
  rating     text NOT NULL CHECK (rating IN ('happy','neutral','unhappy')),
  comment    text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- AI evaluated sentiment, on a user message. Kept apart from human feedback.
CREATE TABLE IF NOT EXISTS core.sentiment (
  message_id uuid PRIMARY KEY REFERENCES core.messages(id) ON DELETE CASCADE,
  label      text NOT NULL CHECK (label IN ('positive','neutral','negative')),
  confidence real NOT NULL,
  model      text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Saved resume profile (no contact details), only with the user's consent.
CREATE TABLE IF NOT EXISTS core.profiles (
  user_id    uuid PRIMARY KEY REFERENCES core.users(id) ON DELETE CASCADE,
  profile    jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- kb: Knowledge Base chunks for hybrid search.
CREATE TABLE IF NOT EXISTS kb.chunks (
  id        text PRIMARY KEY,
  section   text NOT NULL,
  content   text NOT NULL,
  embedding vector(768),
  tsv       tsvector GENERATED ALWAYS AS (to_tsvector('english', section || ' ' || content)) STORED
);
CREATE INDEX IF NOT EXISTS chunks_tsv ON kb.chunks USING gin (tsv);
