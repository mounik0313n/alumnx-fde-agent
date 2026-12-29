# Data model

Postgres 18 on Neon, with pgvector 0.8.7. The schema is written in Drizzle (`lib/db/schema.ts`) and changed only through migrations. **All ids are UUIDv7** (sortable by time). All timestamps are `timestamptz` in UTC; the UI shows IST.

## Schemas (staged layers, see [decoupled-architecture.md](../03-architecture/decoupled-architecture.md))

| Schema | Layer | What |
|---|---|---|
| `raw` | Bronze | `raw.events`: append-only event log (outbox), with `event_id`, `type`, `version`, `occurred_at`, `user_id`, `payload` jsonb, `published_at`; kept 90 days |
| `core` | Silver | The tables below, except `kb_*` |
| `mart` | Gold | **Deferred ([ADR-010](../03-architecture/decisions/ADR-010-live-dashboard.md)); the dashboard reads `core` live.** Planned materialized views: `daily_kpis`, `question_categories`, `sentiment_daily`, `feedback_source`, `cost_by_stage_daily`, `conversation_facts`, `job_ctr`, `ai_human_agreement` |
| `kb` | Reference | `kb.documents`, `kb.chunks` |

## Tables

| Table | Key columns | Indexes and constraints | Notes |
|---|---|---|---|
| `users` | id, username, password_hash, role (`user`/`admin`), created_at | unique(username) | bcrypt hashes |
| `conversations` | id, user_id, title, summary, needs_eval, created_at, updated_at, deleted_at | (user_id, updated_at desc) | Soft delete |
| `messages` | id, conversation_id, **client_id**, role, kind (`text`/`file`/`jobs`), content, payload jsonb, category, status (`pending`/`done`/`failed`), created_at | **unique(client_id)**; (conversation_id, created_at) | `payload` holds sources, job cards and file name/size (never file contents) |
| `user_profiles` | user_id PK, profile jsonb, consent_at, updated_at | — | Only with consent |
| `llm_usage` | id, conversation_id, message_id, stage, model_requested, model_used, input_tokens, output_tokens, thinking_tokens, cached_tokens, cost_usd numeric(12,8), latency_ms, status, error_code, created_at | (created_at); (conversation_id); (stage, created_at) | One row per model call. Source for every cost figure. |
| `tool_calls` | id, message_id, tool, args_hash, status, latency_ms, cache_hit, created_at | (message_id) | Tool calls show up in the conversation detail view |
| `feedback` | id, message_id, user_id, label (`happy`/`neutral`/`not_happy`), reasons text[], created_at, updated_at | **unique(message_id, user_id)** | **Human provided** |
| `sentiment_evaluations` | id, message_id, conversation_id, label, confidence, reason, model, created_at | unique(message_id); (conversation_id) | **AI evaluated**: a separate table on purpose |
| `job_events` | id, message_id, user_id, job_id, event (`shown`/`clicked`), rank, score, created_at | (job_id); (created_at) | Click-through rate |
| `kb_documents` | id, title, content_hash, chunk_count, ingested_at | unique(content_hash) | Each KB version |
| `kb_chunks` | id, document_id, path, content, tokens, embedding vector(768), tsv tsvector (generated) | **HNSW (embedding vector_cosine_ops)**; **GIN(tsv)** | About 45 rows |

## Dashboard queries (all indexed by `created_at`)

| Metric | Query |
|---|---|
| Question types | `count(*) group by category` over user messages |
| Sentiment, combined | For each message, use the human rating if one exists, otherwise the AI evaluation |
| Feedback source | Count of human ratings vs messages that only have an AI evaluation |
| AI–human agreement | Messages with both; % where the labels match |
| Cost | `sum(cost_usd)` by day, by stage, by conversation |
| Job click-through | clicked ÷ shown in `job_events` |

## Database roles

| Role | Rights | Used by |
|---|---|---|
| `neondb_owner` | Everything | Migrations only (CI or local) |
| `web_rw` | Read/write `core`, insert-only `raw.events`, read `mart` and `kb` | `apps/web` |
| `worker_rw` | Read `raw`, write `core` (sentiment, summaries), refresh `mart`, write `kb` | `apps/worker` |

## Branches (Neon)

| Branch | Used by |
|---|---|
| `main` | Production (Vercel prod) |
| `dev` | Local development and evals. A copy-on-write branch from `main`, so it's free and isolated. |
