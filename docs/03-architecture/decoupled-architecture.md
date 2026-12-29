# Decoupled architecture: what we build and why

> **Revision 2 (29 Dec, after the honest review). These five changes take priority over anything below:**
> 1. **The dashboard reads the `core` tables directly**, so a judge's chat shows immediately. `mart` views are deferred until a query is slower than 300 ms ([ADR-010](decisions/ADR-010-live-dashboard.md)).
> 2. **The worker is built as separate code from day 1 but runs inside the web service at first** (`after()` + sweep). It becomes its own Vercel service with QStash only in phase 2, on Fri 1 Jan, if every P0 item is live. A config switch, `EVENT_TRANSPORT=inline|qstash`, decides ([ADR-011](decisions/ADR-011-staged-worker.md)).
> 3. **The grounding check verifies every number, date and amount** against the cited sources ([ADR-012](decisions/ADR-012-number-check.md)).
> 4. **KB search starts in parallel with the planner**, greetings skip the planner, Neon is kept warm during judging, and time to first word is measured from day 1 ([ADR-013](decisions/ADR-013-fast-first-word.md)).
> 5. **Hybrid search vs the whole KB in the prompt is decided by the day-1 eval** ([ADR-014](decisions/ADR-014-retrieval-by-eval.md)).

You shared a reference diagram: *API → Kafka → S3 → Snowflake (Raw → Cleaned → Business Ready, built with dbt) → Power BI*, orchestrated by Airflow and run in Docker. Below is an honest reading of it, then the decoupled design we'll actually build.

## 1. What's good about that picture, and what's wrong for us

That diagram is a **batch/streaming analytics pipeline for market data**. Ours is an **interactive AI agent** whose reply has to start streaming in under 3 seconds. The *ideas* transfer; the *tools* mostly don't.

| In the picture | Idea worth copying | That tool for us? | Our equivalent ($0) | Why |
|---|---|---|---|---|
| API (source) | Clear sources of data | — | Web chat, the KB doc, the Alumnx Jobs MCP server | — |
| **Kafka** | Events separate producers from consumers | ❌ Needs always-on brokers. Self-hosted, it's a server to run; managed, it costs money. Way beyond our volume (hundreds of events a day). | **Upstash QStash**: an HTTP event queue with retries, a dead-letter queue (failed events kept for inspection), delays, deduplication and schedules. **Free plan: 1,000 messages a day.** | Same decoupling, no servers to run |
| **S3** | A permanent raw landing zone | ❌ We must **not** keep raw resumes, and our events are tiny JSON | Postgres schema **`raw`**: an append-only `raw.events` table | Raw stays replayable without a second store |
| **Snowflake** + medallion layers | Raw → cleaned → business-ready | ❌ Billed for compute while running; a separate warehouse for kilobytes of data is waste | **The same staged layers inside Neon Postgres:** `raw` (bronze) → `core` (silver) → `mart` (gold) | Same discipline, one database, $0 |
| **dbt** | Versioned SQL transforms | ⚠️ Free and good, but it adds a Python toolchain and CI for about 6 transforms | SQL views and materialized views, **versioned in Drizzle migrations** under `infra/sql/marts/` | Fewer moving parts. Can switch to dbt-core later with no redesign. |
| **Airflow** | Orchestration and schedules | ❌ Needs a scheduler, workers and a metadata database, running all the time | **QStash schedules** (cron) that call worker endpoints | Free plan has 10 schedules; we need 2 |
| **Docker** | The same environment everywhere | ✅ For local dev | `docker compose` runs Postgres 18 with pgvector and Redis locally. Production is serverless. | Every developer and CI get the same stack |
| **Power BI** | A separate reporting layer | ❌ Licences, and judges need it on the live link | The in-app dashboard: **reads `core` directly for now** (data is tiny); `mart` views later if needed | Judges see their own chat immediately |

**Verdict:** copy the *shape* (sources → event bus → staged data → serving and reporting, plus orchestration and containers). Swap every heavy tool for a serverless free one. Copying the tools literally would cost real money every month and 2–3 days of setup we don't have.

## 2. Three ways to build it

| | A. Modular monolith | **B. Event-driven, 2 deployed services (recommended)** | C. Full microservices |
|---|---|---|---|
| Deployed units | 1 | **2: `web` and `worker`** | 5+ (web, agent, jobs, worker, analytics) plus a broker |
| How they communicate | Function calls | **Shared packages inside a service; events between services** | Network calls everywhere |
| Background work | `after()` plus a sweep | **QStash events with retries and a dead-letter queue** | A broker |
| Failure isolation | Low | **A failing sentiment or analytics worker can't break chat** | High, but more things can fail |
| Extra setup vs A | — | **About +3 h** | +2–3 days |
| Monthly cost | $0 | **$0** | $20–100+ |
| Ready by 3 Jan | Yes | **Yes** | **No** |

**Decision: B** ([ADR-009](decisions/ADR-009-decoupled.md)). It's truly decoupled at the points that matter: the request path vs background processing, the transactional data vs the dashboard data, and our code vs the Alumnx portal. And it costs the same as the monolith.

## 3. The design

```
SOURCES            SERVING (Vercel: web)              EVENT BUS              PROCESSING (Vercel: worker)          DATA PLATFORM (Neon Postgres)        REPORTING
──────────         ─────────────────────────          ──────────────         ───────────────────────────          ────────────────────────────         ─────────
Web chat users ──► Chat API (streamed)                                        ┌► sentiment worker ─┐               raw.events   (bronze, append-only)
                    └ Agent runtime:                 Upstash QStash          ├► summary worker    ├──► writes ──►   core.*       (silver: conversations, messages,
KB doc ──(ingest)──► planner → tools → composer ──►  (events, retries,  ───┼► analytics worker  ┘                              usage, feedback, sentiment…)
Alumnx Jobs MCP ◄──  Jobs gateway (allowlist,         dead-letter queue,     └► ingest job (KB)                     mart.*       (gold: KPIs, categories,     ──► Dashboard
                      parser, breaker)                schedules)                                                                  sentiment, cost by stage)        (reads core live) 
                    Upstash Redis: rate limits · budgets · caches · locks                                           kb.chunks    (pgvector + full-text)
```

### 3.1 Serving: `apps/web` (Vercel project `alumnx-web`)
- UI, login, chat API (streamed), feedback API, dashboard API (reads **`core` directly**, ADR-010).
- Runs the **agent in the request path**: planner → tools → composer → grounding check. It has to, because the user is waiting for the reply.
- **What happens on each message (the "outbox" pattern):**
  1. Save the message and an event row to `raw.events` in **one transaction**.
  2. Publish to QStash.
  3. If publishing fails, the event stays unpublished, and a scheduled "relay" picks it up. **No event is ever lost, even if QStash is down.**

### 3.2 Event bus: Upstash QStash
| Event | Producer | Consumers |
|---|---|---|
| `message.completed` | web | sentiment worker, summary worker (every 6th turn), analytics (debounced) |
| `feedback.submitted` | web | analytics (debounced) |
| `resume.analysed` (counts only, **no personal data**) | web | analytics |
| `job.clicked` | web | analytics |
| `kb.updated` | CI / admin | ingest job |

- Every event has an `event_id` (UUIDv7), `type`, `version`, `occurred_at`, `user_id` (internal id) and a payload checked by **Zod**.
- Consumers are **idempotent**: they record `event_id`s they've already handled.
- **Signed delivery:** workers verify the `Upstash-Signature` header with the QStash signing keys and reject anything unsigned.
- **Retries:** exponential backoff. After that, the **dead-letter queue** keeps the event for 3 days on the free plan, and the Ops tab shows the count.
- **Schedules (2 of the 10 allowed):**
  - outbox relay and sweep every 30 min
  - mart refresh every 30 min
  - (Deferred with `mart`, see ADR-010: the dashboard reads live tables, so no refresh is needed.)
- **Quota maths:**
  - 1,000 deliveries a day (each retry counts).
  - About 2.5 deliveries per chat message, plus 96 a day for schedules, leaves room for **about 350 chat messages a day**.
  - Enough for judging. Tight for heavy dev days: dev uses the **local QStash dev server**.
  - If the quota runs out, the web app processes inline via `after()`. **Degraded, not broken.**
  - Pay-as-you-go is $1 per 100K messages if ever needed.

### 3.3 Processing: `apps/worker` (Vercel project `alumnx-worker`)
- HTTP endpoints only QStash can call (signature check): `/events/sentiment`, `/events/summary`, `/events/analytics`, `/jobs/ingest-kb`, `/jobs/relay`, `/jobs/refresh-marts`.
- A crash, slow deploy or bug here **can't take chat down**. It can be deployed and rolled back on its own.
- It holds its own minimal secrets: Gemini, database and QStash signing keys. **No MCP link.**

### 3.4 Data platform: staged layers in Neon Postgres
| Schema | Layer | Contents | Written by | Read by |
|---|---|---|---|---|
| `raw` | Bronze | `raw.events`: append-only, never updated, kept 90 days | web (outbox) | worker |
| `core` | Silver | users, conversations, messages, user_profiles, llm_usage, tool_calls, feedback, sentiment_evaluations, job_events | web and worker | web (chat), worker |
| `mart` | Gold | **Deferred (ADR-010).** Planned materialized views: `daily_kpis`, `question_categories`, `sentiment_daily` (human, AI, combined), `feedback_source`, `cost_by_stage_daily`, `conversation_facts`, `job_ctr`, `ai_human_agreement` | worker refresh | **dashboard only** |
| `kb` | Reference | `kb.documents`, `kb.chunks` (HNSW + GIN) | ingest job | the agent's search_kb |

**Database roles:** `web_rw` (core read/write, raw insert-only, mart read), `worker_rw` (raw read, core write, refresh marts), `owner` (migrations only). Each service gets **only the rights it needs.**

### 3.5 Shared packages (monorepo, pnpm workspaces)
```
apps/web            Next.js: UI, chat API (BFF), dashboard API
apps/worker         Next.js route handlers: event consumers and scheduled jobs
packages/agent      planner · executor · composer · grounding · prompts
packages/tools      search-kb · analyse-resume · find-jobs · get-profile
packages/jobs-gateway  MCP client · tool allowlist · Markdown parser · scoring · circuit breaker
                       (a boundary layer: the portal's format never leaks past this package)
packages/llm        Gemini client · pinned models · pricing · usage · fallback
packages/events     event schemas (Zod) · outbox · QStash publisher · signature check
packages/db         Drizzle schemas for raw/core/mart/kb · queries
packages/security   rate limits · budgets · personal-data removal · file checks · session
packages/config     env validation (Zod): the app refuses to boot with missing or invalid env vars
infra/docker-compose.yml   postgres:18 + pgvector · redis · upstash-compatible REST proxy (local only)
infra/sql/          roles.sql · marts/*.sql
evals/  tests/  docs/  knowledge-base/  test-data/
```

**Boundaries are enforced, not just hoped for:**
- `apps/*` may import `packages/*`, never the other way round.
- Only `packages/jobs-gateway` may import the MCP SDK.
- Only `packages/llm` may import the Gemini SDK.
- Checked with ESLint `no-restricted-imports` in CI.

### 3.6 Orchestration and environments
| | Local | Production |
|---|---|---|
| Containers | `docker compose up`: Postgres and Redis | Serverless (Vercel ×2, Neon, Upstash) |
| Queue | QStash local dev server | QStash (free) |
| Schedules | Run manually | QStash cron |
| CI/CD | GitHub Actions: lint (boundary rules too), types, tests, gitleaks, migrations | Vercel deploys each app on its own when its folder changes |

## 4. Honest costs of decoupling

- **+About 3 h** of setup: monorepo, a second Vercel project, QStash, the outbox, signature checks.
- **Two deploys to keep in step.** Mitigation: event schemas carry a version, and consumers accept version N and N−1.
- ~~The dashboard isn't instant~~: fixed by ADR-010, the dashboard reads live tables.
- **Phase 2 may not happen.** If the worker still runs inside web on 3 Jan, the README and video say so plainly (ADR-011).
- **One more dependency (QStash).** Mitigation: the outbox plus the inline `after()` fallback.
- **This is where the decoupling stops, deliberately:**
  - The agent stays inside `web`, because a network hop to a separate "agent service" would add latency and another failure point to every message for no benefit at this scale.
  - The `packages/agent` boundary means it can be moved into its own service later without a rewrite.
