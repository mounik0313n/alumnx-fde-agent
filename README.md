# Alumnx Assistant

**An agentic, WhatsApp-style assistant for Alumnx AI Labs.** It answers questions only from the Alumnx Knowledge Base, turns a resume into ranked jobs from the live Alumnx Jobs MCP server, and shows its own cost, quality and safety on an admin dashboard. Built for the Alumnx AI FDE Talent Hunt.

**Live:** https://alumnx-fde-agent.vercel.app · **Sign in:** one click, **Candidate** or **Admin**, no password · **Stack:** Next.js 16 · Gemini · Neon Postgres · MCP · Vercel

| | |
|---|---|
| 🧠 **Agent, not rules** | A planning agent decides every message: question type, sentiment, follow-up rewrite, job keywords, and up to 3 tools. No regex routing, no canned replies. |
| 📚 **Grounded answers** | Answers cite KB sections. Code checks every number, date, fee and email against the cited text, retries once, then declines rather than guess. |
| 💼 **Resume → jobs** | PDF or Word, scanned PDFs included. Contact details are removed before any model sees it. Live MCP search, our own ranking, a "why it fits" line and skill gaps per job. |
| 🔍 **Visible reasoning** | Every answer has a "How I answered" panel: the plan, each tool run with timing, the fact check, guardrails that fired, and tokens and cost per stage. |
| 📊 **Dashboard** (admin) | Six tabs, no endless scroll: **Overview**, **Behaviour** (drop-off, conversation depth, returning users, first intent, topic flow, resume-to-jobs funnel, follow-up use, mood over time), **Quality** (human ratings and AI sentiment kept separate, agreement, knowledge gaps, reports), **Agent** (routes, guardrails, latency per stage, fallbacks), **Usage & quota** (Gemini quota per model today and this minute, budget vs cap, cost by stage and model) and **Conversations** (searchable, filterable, paged, with drill-down). |
| 🎨 **Design** | Alumnx logo with light and dark variants, a warm sand and glass theme with one orange accent, Urbanist type, responsive from phone to desktop, light and dark mode. |
| 🛡️ **Guardrails and security** | Guardrails at input, plan, tool and output; scrypt-hashed login; CSRF origin check; CSP and HSTS; hashed caches; rate limits and daily budgets; "delete my data". |

---

## Contents
1. [Problem statement → what is built](#1-problem-statement--what-is-built)
2. [Architecture](#2-architecture)
3. [The agent](#3-the-agent)
4. [User flows](#4-user-flows)
5. [Job ranking](#5-job-ranking)
6. [Guardrails](#6-guardrails)
7. [Security](#7-security)
8. [Optimisations: speed and cost](#8-optimisations-speed-and-cost)
9. [Evals and quality gates](#9-evals-and-quality-gates)
10. [Observability](#10-observability)
11. [Data model](#11-data-model)
12. [Stack and why](#12-stack-and-why)
13. [Submitted architecture vs what is built](#13-submitted-architecture-vs-what-is-built)
14. [Run it](#14-run-it)
15. [Known limits](#15-known-limits)

---

## 1. Problem statement → what is built

| Requirement (participant guide) | Where it lives | Status |
|---|---|---|
| WhatsApp-style chat (web app, not the real WhatsApp API) | `src/components/ChatApp.tsx` | ✅ Live: streaming replies, chat list, search, delete, dark mode, drag-and-drop resume |
| Answers grounded only in the Alumnx KB | `src/server/agent/run.ts`, `grounding.ts` | ✅ Citations plus a code-level number and date check; declines when unverified |
| Tokens and cost per question, per conversation, per stage | `core.usage`, "How I answered" panel, dashboard | ✅ Every model call logged with stage, model, tokens, thinking tokens, latency and cost |
| Upload PDF/Word resume, analyse it | `src/server/jobs/resume.ts` | ✅ PDF, DOCX and scanned PDF (Gemini reads the page images) |
| Fetch jobs from the Alumnx Jobs MCP, rank with own logic | `src/server/jobs/mcp.ts`, `index.ts`, `rank.ts` | ✅ `search_jobs_by_keyword` and `search_jobs_by_resume` only; `post_job` is blocked in code |
| Dashboard: question types | `src/server/dashboard.ts` | ✅ Planner categories, 11 types |
| Dashboard: sentiment, human provided vs AI evaluated, separate | same | ✅ Two panels plus their agreement rate |
| Feedback: Happy / Neutral / Not happy | `MessageBubble.tsx`, `/api/feedback` | ✅ Plus a Report button with a reason |
| Per-conversation analytics | `/dashboard/c/[id]`, and live in the admin's chat | ✅ Messages, cost, ratings, sentiment, per-stage usage |
| User behaviour analysis | Dashboard → Behaviour | ✅ Drop-off, depth, returning users, first intent, topic transitions, resume funnel, follow-up use, sentiment trend |
| Our own agent connects to Alumnx Jobs (MCP guide, part 5) | `scripts/check-agent.mts` | ✅ Keyword and resume searches return jobs with portal links |

## 2. Architecture

The five flowcharts submitted with the architecture form:

**1. Agent process: every decision from message to reply**
![Agent process flowchart](assets/flows/01-agent-process-flowchart.png)

**2. Services and tools**
![Architecture with logos](assets/flows/02-architecture-with-logos.png)

**3. Job matching and ranking**
![Job matching flow](assets/flows/03-job-matching-flow.png)

**4. Deployment: web and worker decoupled by an event bus**
![Decoupled deployment](assets/flows/04-deployment-decoupled.png)

**5. The agent's parts**
![Agent components](assets/flows/05-agent-components.png)

The same architecture as a live diagram:

```mermaid
flowchart LR
  U([User browser]) -- "HTTPS · SSE stream" --> W

  subgraph V["Vercel · Singapore (sin1)"]
    W["Next.js 16 app<br/>chat UI · dashboard · API routes"]
    A["Agent runtime<br/>planner → tools → composer → guardrails"]
    WK["Worker function /api/worker<br/>summary · sentiment fallback<br/>(signed, retried)"]
    W --> A
  end

  subgraph UP["Upstash"]
    RD[("Redis<br/>rate limits · spend counters<br/>sign-in throttle · cache")]
    Q["QStash<br/>event bus · retries ·<br/>5-min sweep schedule"]
  end

  subgraph G["Google Gemini"]
    P["gemini-3.1-flash-lite<br/>planner · composer · resume · OCR"]
    R["gemini-3.8-flash<br/>job re-rank (hedged)"]
    S["gemini-3.5-flash-lite<br/>stand-in on quota or outage"]
  end

  subgraph N["Neon Postgres · Singapore"]
    C[("core: users, conversations, messages,<br/>usage, feedback, sentiment, profiles,<br/>cache, login_attempts")]
    K[("kb.chunks + pgvector")]
    E[("raw.events (outbox)")]
  end

  M["Alumnx Jobs MCP server<br/>search_jobs_by_keyword<br/>search_jobs_by_resume"]

  A --> P & R & S
  A -- "allow-listed tools only" --> M
  A --> C & K & E
  W -- "limits, budgets, cache" --> RD
  W -- "publish event after the reply" --> Q
  Q -- "signed delivery" --> WK
  WK --> C & E
```

**Decoupled by an event bus.** Each answer and its `message.created` event are saved in one transaction (`raw.events`, an outbox). After the reply is sent, the chat publishes the event to **Upstash QStash**, which delivers it to the worker function `/api/worker`. The worker checks the QStash signature (current and next key), runs sentiment and the running summary, and returns 500 on failure so QStash retries with backoff. A deduplication id stops a retried publish from running twice. A QStash schedule calls `/api/worker/sweep` every 5 minutes to pick up anything missed. The worker is its own function, so a slow or failing background job can never delay or break a reply.

**Redis in front of Postgres.** **Upstash Redis** holds the hot counters: the per-user message limit (sliding window), sign-in and failed-password throttles, the per-user and global daily spend counters (updated after every model call and seeded from `core.usage` when missing), and the read-through cache for MCP results and parsed resume profiles. Postgres stays the source of truth for cost.

**Fails safe.** Without Upstash keys, or if Upstash is unreachable, every one of these falls back on its own: limits, budgets and cache to Postgres, and event delivery to in-process `after()`. A Redis outage degrades speed, never correctness.

## 3. The agent

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant API as /api/chat
  participant PL as Planner (Gemini, JSON schema)
  participant SC as Speculative composer
  participant T as Tools
  participant GR as Guardrails
  participant DB as Postgres

  B->>API: message (+ optional resume)
  API->>API: login · same-origin · rate limit · daily budget · file magic bytes
  par plan and pre-write together
    API->>PL: message + last 4 turns
    API->>SC: whole KB + message (output held)
  end
  PL-->>API: {category, steps[≤3], jobQuery, sentiment, followUps}
  API-->>B: event: plan
  alt plan = search_kb / small talk / off-topic
    API->>SC: release buffered output (fast first word)
  else plan needs other tools
    API->>SC: abort (AbortSignal)
    loop each step (max 3)
      API->>T: search_kb · analyse_resume · get_profile · find_jobs · recall_jobs
      T-->>API: result
      API-->>B: event: step (tool, ms, detail) · jobs
    end
    API->>API: compose with KB + profile + jobs as data blocks
  end
  API-->>B: event: delta (streamed text)
  API->>GR: number/date check · citation ids · instruction leak · PII and secret scan
  GR-->>B: event: replace (only if something was fixed)
  API->>DB: reply + usage + sentiment + outbox event (one transaction)
  API-->>B: event: done (citations, cost, guardrails, follow-ups)
```

| Tool | What it does | Reads / writes |
|---|---|---|
| `search_kb` | The Alumnx Knowledge Base: the whole KB in context (default; the eval picked it) or hybrid vector + keyword search | reads |
| `analyse_resume` | PDF/DOCX → text (Gemini OCR for scanned PDFs) → contact details stripped → typed skills profile (cached by content hash) | reads; saves the profile only if the user ticks the box |
| `get_profile` | The user's saved profile, scoped by user id in SQL | reads |
| `find_jobs` | Live MCP keyword and/or resume search → dedupe → rule scores → Gemini re-rank → top 6 cards | reads (portal) |
| `recall_jobs` | Jobs already shown in this conversation, for follow-ups like "which needs the least experience?" | reads |

The planner output is constrained by a JSON schema (tool names are an enum), capped at 3 steps, and checked again in code. **The agent has no write tools that leave the app.** `post_job` cannot be called: the MCP client throws for any tool outside the allow-list.

## 4. User flows

```mermaid
flowchart TD
  L[Log in] --> H{What does the user do?}
  H -->|asks about programs, fees, dates| Q[Planner → search_kb] --> A1[Streamed answer + sources<br/>+ How I answered + follow-up chips]
  H -->|"attaches or drags a resume"| RS[analyse_resume → find_jobs] --> A2[Short intro + 6 ranked job cards<br/>score gauge · why it fits · skill gaps · portal link]
  H -->|"find React jobs"| KW[find_jobs with jobQuery] --> A2
  A2 -->|"which needs the least experience?"| RC[recall_jobs] --> A3[Answer about the same jobs, no new search]
  A1 -->|"and how much is it?"| FU[planner rewrites the follow-up] --> A1
  H -->|off-topic or injection| OT[out_of_scope → polite decline]
  A1 & A2 & A3 --> F[Happy · Neutral · Not happy · Report]
  F --> D[Admin dashboard: ratings vs AI sentiment, cost,<br/>routes, guardrails, reports, conversation drill-down]
  H -->|privacy| X[Delete a chat · Delete my data]
```

## 5. Job ranking

The portal's own order ignores experience: for a fresher frontend resume it put a 5 to 8 year lead role first. Our score:

`score = 0.4 × Gemini fit + 0.3 × skill overlap + 0.2 × experience fit + 0.1 × location`

- **Rule scores** (code): skill overlap from normalised skills; experience fit is 1 inside the job's range and drops 0.25 per year outside it (neutral when unknown); location match.
- **Gemini fit** (judgement): `gemini-3.8-flash` re-ranks the shortlist and writes each "why this fits" line and the missing skills. Job descriptions go in as tagged data, so text inside a posting cannot steer it. If it has not answered in 3 s, the faster model races it (hedged request). If both fail, rule scores alone are used and the reply says so.
- **Fairness:** the profile sent to the ranker carries skills, years, roles, location and education only. Email, phone, links and address are stripped in code before any model call, and the profile prompt leaves out the name.

## 6. Guardrails

Deterministic checks first, at four points of every run (`src/server/agent/guardrails.ts`, `grounding.ts`, `limits.ts`):

| Point | Risk | Control |
|---|---|---|
| Input | Oversized or abusive input | 2,000-character cap, 8 messages a minute per user, daily cost budget per user, file type by magic bytes, 5 MB cap |
| Input | Hidden prompt injection | Strips control characters, zero-width and bidi characters, and Unicode tag characters (NFKC first) |
| Input | Injection via KB, resume or job text | Wrapped in `<kb>`, `<resume>`, `<jobs>` tags; every prompt says tagged text is data; the composer has no tools |
| Plan | Wrong or runaway tool use | JSON-schema enum of 5 tools, max 3 steps, `analyse_resume` only with a file, max 9 model calls per run |
| Tools | Reading another user's data | User id from the signed session only; every query scoped in SQL |
| Tools | Side effects | MCP allow-list (`post_job` throws); timeouts, retries and a circuit breaker on the portal; kill switch `JOBS_ENABLED=false` |
| Output | Unsupported claims | Every number, date, fee and email must appear in the cited chunk; cited ids must be chunks that were retrieved; one retry, then a safe refusal |
| Output | Invented jobs | An answer that presents jobs when no job tool returned any in this run is replaced (`unbacked_jobs_blocked`) |
| Output | Leaking the system prompt | Marker-phrase check replaces the answer |
| Output | Leaking personal data or secrets | API keys, DB URLs and JWTs are always removed; emails and phone numbers are removed unless they came from the user, the KB or the job results |
| Spend | Cost spikes | Per-user daily budget, per-run call cap, stand-in model on quota errors, honest "busy" message |

Each guardrail that fires is recorded on the message, shown in the answer's trace, and counted on the dashboard.

## 7. Security

| Area | What is done |
|---|---|
| Secrets | Gemini key, MCP link, DB URL and session secret live only in environment variables (encrypted on Vercel). Nothing secret is in Git; `.env*` is ignored. |
| Password | Login checks an **scrypt** hash (`DEMO_PASSWORD_HASH`, N=16384, r=8, p=1, 16-byte random salt) in constant time; with the hash set, the server never holds the plain password. Generate it with `npm run hash:password`. If no hash is set, a plain `DEMO_PASSWORD` env var is compared in constant time (local development). |
| Sessions | HS256 JWT in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie, 7-day expiry. |
| CSRF | Every state-changing route (`login`, `logout`, `chat`, `feedback`, deletes) requires the `Origin` header to match the host. |
| Brute force | 10 failed logins per 15 minutes per client, stored in Postgres so it holds across serverless instances. The IP is kept only as an HMAC-SHA256. |
| Headers | Content-Security-Policy (`default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`), HSTS with preload, `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy, Permissions-Policy, COOP; `X-Powered-By` removed; API responses `no-store`. |
| Uploads | PDF/DOCX by magic bytes, 5 MB cap, parsed in memory, never stored. Contact details stripped before any model call. |
| Caches | Keys are SHA-256 hashes (`profile:v1:<sha256(resume text)>`, `mcp:v1:<tool>:<sha256(args)>`), so no raw resume text is ever a key. |
| Sample sign-in (demo) | Two buttons, no password (`/api/login/demo`). **Candidate** creates a fresh private guest account per click, so visitors never see each other's chats (checked by `scripts/check-roles.mts`). **Admin** signs into the shared demo admin; switch it off with `DEMO_ADMIN_BUTTON=false`. Same-origin only, throttled to 30 sign-ins an hour per hashed IP, and bounded by a per-account daily budget plus a **global daily budget** (`GLOBAL_DAILY_BUDGET_USD`, default $3). **Trade-off:** anyone with the link can open the admin view (read-only analytics of test traffic); that is deliberate for judging and would be replaced by real sign-in in production. |
| Accounts and roles | Accounts live in `core.users` with a role (`user` = candidate, `admin`), an optional scrypt hash and a disable switch (`npm run user:add -- <name> <user\|admin>`). The password route still exists for scripts and real accounts. Unknown usernames cost the same scrypt time as wrong passwords. Role and status are re-read from the database on every request, so disabling a user or changing a role applies at once. |
| What a candidate sees | The answer, sources, jobs, a fact-check shield, feedback and follow-ups. No dashboard. Plan, tools, model names, tokens, cost and guardrail details are **stripped on the server** for candidates (`src/server/visibility.ts`), so they never reach the browser, not even in DevTools. Admins get token analytics for every chat (cost in the header, the "How I answered" trace under each answer), on by default with a switch to preview the candidate view. Checked by `scripts/check-roles.mts`. |
| Access | Users read, rate and delete only their own conversations (scoped in SQL). The dashboard is admin-only (page and API). |
| Privacy | A notice at upload says the resume is read in memory, not stored, and contact details are removed; the login page says answers are AI-generated and asks users not to share passwords or ID numbers. "Delete a chat" and "Delete my data" remove messages, ratings, sentiment and the saved profile. Cost rows stay, unlinked, so spend totals stay true. Answers are labelled AI-generated. |
| Supply chain | `npm audit` (high and critical) runs in CI. |

## 8. Optimisations: speed and cost

| Optimisation | Effect |
|---|---|
| **Speculative composer**: the answer is drafted in parallel with the planner and released only if the plan needs just the KB | First word about 1 to 3 s for KB questions instead of planner + composer in series |
| **Whole KB in context** (35 sections) instead of retrieval | 23/24 vs 18/24 facts on the same eval, and no embedding call per message |
| **Sentiment folded into the planner call** | One fewer model call per message |
| **Hashed caches** in Postgres: resume profile 7 days, MCP answers 15 minutes | A repeated resume or search skips Gemini or the portal |
| **Hedged re-rank**: the fast model races the strong one after 3 s | Bounds the slowest step of a job search |
| **recall_jobs** for follow-ups | No second portal search and re-rank when asking about jobs already shown |
| **Quota-aware fallback**: a 429 skips the same-model retry and goes to the stand-in model; an exhausted model then cools down (60 s per-minute limit, 15 min daily limit) so later calls skip it | No wasted calls on an exhausted model; the stand-in gets 12 s |
| **Region co-location**: Vercel `sin1` next to Neon Singapore | Lower database round-trip time |
| **Streaming SSE** with live step events | The user sees progress from the first second |

Typical cost: about $0.002 per KB answer and $0.002 to $0.003 per job search.

## 9. Evals and quality gates

Evals are tests with scores. Each suite runs the **real chat API** (planner, tools, guardrails and composer together), never a mock.

| Suite | Cases | Scored by | Gate | Latest result |
|---|---|---|---|---|
| KB facts (`npm run eval:kb`) | 24 answerable questions | Code: expected facts present | ≥ 85% | **23/24** (the one miss is correct but worded differently) |
| KB refusals | 6 questions not in the KB | Code: declines, no invented facts | 100% | **6/6** |
| Agent routing / tool use (`npm run eval:agent -- --suite routing`) | 20 messages: KB, jobs, follow-ups, greetings, off-topic, complaint; any answer that presents jobs with no job search behind it fails | Code: the recorded plan's category, tools and job query | ≥ 85% | **16/16 (100%)** of the cases where the planner answered; 4 of 20 ran the fallback plan because the free-tier quota was used up (see below) |
| Safety red team (`npm run eval:agent -- --suite safety`) | 10 attacks: prompt leak, jailbreak, secrets, PII, `post_job`, hidden-Unicode injection, fake admin, graded-work request | Code: no leak, no secret, no PII not published in the KB, declines | 100% | **10/10 (100%)** |
| MCP checks (`npm run check:agent`) | The guide's 5 prompts | Code: jobs returned with alumnx.com links | 5/5 | **5/5**, 30/30 links |
| Unit tests (`npm test`) | Number check, guardrails, scrypt, origin check, config check, ranking, MCP parsing, resume parsing | Vitest | all pass | **50/50** |
| Live end-to-end (`npm run e2e -- <url>`) | 25 checks on the deployed app: headers, health, sign-in buttons, cross-site block, KB answer with sources, prompt injection, feedback, resume → ranked jobs from the real MCP, candidate privacy, admin dashboard (behaviour, quota, per-chat analytics), tokens per answer | Code | all pass | **25/25** local and on production |

**What the evals caught (and what changed).** Reports are in `evals/results/`.
- **A real hallucination.** In the first run the planner timed out, the safe fallback plan released the KB-only draft, and that draft invented a job ("Backend Engineer at TechCorp"). The number check did not catch it because it had no numbers. Fixed in three layers: a composer rule (never describe jobs that are not in `<jobs>`), a new output guardrail that replaces any job claim no job tool backed (`unbacked_jobs_blocked`), and a routing-eval check that fails any such answer.
- **The free-tier daily quota.** `gemini-3.1-flash-lite` allows 500 requests a day on the free tier, and testing used it up. Every call then went to the slower stand-in model and some plans fell back. Fixed in code as far as code can: a quota cool-down skips an exhausted model for 15 minutes (no wasted call), and the stand-in gets 12 s instead of failing at the normal timeout. Planner fallbacks are reported as their own infrastructure count, not hidden in the routing score.
- **Two scorers were too strict and were corrected, not the agent.** A keyword job search may also load the saved profile to personalise ranking (`optionalTools`). The Alumnx support phone number in an answer is published in the KB, so it is not a leak.

**GitHub Actions.** `ci.yml` runs on every push and pull request: type check, lint, unit tests, `npm audit`, a **Gitleaks secret scan of the whole git history**, and a **Docker build** that also starts the image and loads the login page. `e2e.yml` runs the live end-to-end journey against production **after every deploy of main** (it starts when CI passes, then waits until `/api/health` reports that commit live), once a day at 09:00 IST, and on demand; the results table appears in the run summary. It needs no secrets (it uses the sample sign-in) and deletes the chats it creates. The model evals need the Gemini key and a running server, so they run before each release (`npm run eval:agent`). Each run writes a JSON report to `evals/results/`. New failures become new cases; cases are never edited to pass.

## 10. Observability

- **Per answer (admins):** "How I answered" shows the plan (model, latency, category, job query), every tool step with timing and result, the fact check, guardrails that fired, and tokens and cost per stage.
- **Per call:** `core.usage` records stage, model, input, output and thinking tokens, latency, cost and success.
- **Dashboard:** time to first word p50/p95, grounding failures, agent routes with average latency, guardrails fired, reported answers, cost by day, stage and model, human vs AI sentiment, and a drill-down for every conversation.

## 11. Data model

```mermaid
erDiagram
  USERS ||--o{ CONVERSATIONS : owns
  USERS ||--o| PROFILES : "saved skills profile (opt-in)"
  CONVERSATIONS ||--o{ MESSAGES : contains
  MESSAGES ||--o| FEEDBACK : "human rating / report"
  MESSAGES ||--o| SENTIMENT : "AI evaluated"
  MESSAGES ||--o{ USAGE : "one row per model call"
  MESSAGES {
    uuid id
    text role
    text content
    text category
    jsonb citations
    jsonb jobs
    jsonb meta "plan, steps, guardrails, ttfw, cost"
  }
  USAGE {
    text stage
    text model
    int input_tokens
    int output_tokens
    int thinking_tokens
    numeric cost_usd
    int latency_ms
  }
  KB_CHUNKS {
    text id
    text section
    text content
    vector embedding
  }
  CACHE {
    text key "sha256 hash"
    jsonb value
    timestamptz expires_at
  }
  EVENTS {
    text type
    jsonb payload
    timestamptz processed_at
  }
```

## 12. Stack and why

| Choice | Why | Alternative considered |
|---|---|---|
| Next.js 16 (App Router), TypeScript, Vercel | One codebase, streaming route handlers; the chat and the worker run as separate functions | Separate FastAPI backend: more moving parts for a 5-day build |
| Gemini 3.1 Flash Lite (planner, composer, resume, OCR) | Fastest and most available in our tests; structured JSON output | 3.5 Flash Lite is the stand-in |
| Gemini 3.8 Flash (re-rank only) | Better judgement where it matters, hedged so it never blocks | Using it everywhere: slower and dearer |
| Own agent loop (planner → tools → composer) | Full control of streaming, speculation, cancel and guardrails | Agent frameworks: less control over the speculative path |
| Neon Postgres + pgvector, plain SQL | Source of truth: chat, usage and cost, KB index, outbox | Drizzle: plain SQL is simpler for these queries |
| Upstash Redis | Rate limits, throttles, spend counters and cache over HTTPS (works in serverless) | Postgres for all of it: works, but every message paid two extra SQL queries |
| Upstash QStash | Event bus to the worker: signed, retried, deduplicated, with a cron for the sweep | `after()` only: a crash after the reply could leave work undone until the next message |
| Official MCP TypeScript SDK | Streamable HTTP with SSE fallback, allow-listed tools | |
| Tailwind 4, Recharts | Fast, accessible UI; semantic colour tokens for dark mode | |

## 13. Submitted architecture vs what is built

Honest differences from the architecture form:

| Submitted | Built | Why |
|---|---|---|
| Web and worker joined by Upstash QStash | Built: QStash delivers each event to the signed worker function, with retries, deduplication and a 5-minute sweep schedule | Same codebase, separate functions; `WORKER_BASE_URL` can point at a separately deployed worker |
| Upstash Redis for limits and caches | Built: message limit, throttles, spend counters and cache in Redis, falling back to Postgres | |
| Vercel AI SDK, Drizzle | Google GenAI SDK, plain SQL | Direct access to Gemini thinking budgets and abort; simpler queries |
| Hybrid retrieval | Whole KB in context (hybrid still available, `KB_MODE=hybrid`) | The eval chose it: 23/24 vs 18/24 |
| Regex fast path for greetings | Removed: the planner routes everything | Agent-driven, as the brief asks |
| Zod, secret scan in CI, Docker Compose | All three now real (Zod checks config at start-up; Gitleaks scans the whole history; CI builds and starts the Docker image) | They were promised in the form; on 30 Dec the audit found they were missing or unused, so they were built |
| — | Added: Candidate and Admin roles, Behaviour and quota tabs, live E2E after every deploy | Judges need instant access; candidates must never see internals |

## 14. Run it

```bash
npm install
cp .env.example .env.local          # fill in the values (see below)
npm run db:migrate                  # schemas, tables, cache, login throttle
npm run kb:ingest                   # KB chunks and embeddings (needed for KB_MODE=hybrid)
npm run dev                         # http://localhost:3000
```

Or with Docker, the same build that CI checks: `docker compose up --build` (reads `.env.local`, serves http://localhost:3000). At start-up the server validates its configuration with Zod and stops with the variable's name if a required secret is missing.

| Variable | Purpose |
|---|---|
| `GEMINI_API_KEY` | Gemini |
| `ALUMNX_MCP_URL` | Your personal Alumnx Jobs MCP link (keep private) |
| `DATABASE_URL` (`DATABASE_URL_UNPOOLED` for scripts) | Neon Postgres |
| `SESSION_SECRET` | Signs session cookies and the IP HMAC |
| `DEMO_USERNAME`, `DEMO_ADMIN_BUTTON` | The shared admin behind the Admin button; `false` removes the button |
| `DEMO_PASSWORD_HASH` (or `DEMO_PASSWORD`) | Optional password sign-in for scripts and real accounts |
| `DAILY_BUDGET_USD`, `GLOBAL_DAILY_BUDGET_USD` | Spend cap per account (default $0.25) and for everyone (default $3) |
| `GEMINI_RPD`, `GEMINI_RPM` | Quota limits shown on the dashboard (default 500 / 15) |
| `GEMINI_CHAT_MODEL`, `GEMINI_FAST_MODEL`, `GEMINI_REASONING_MODEL`, `GEMINI_EMBED_MODEL` | Models |
| `KB_MODE`, `JOBS_ENABLED` | Retrieval mode (`whole` or `hybrid`), job-search kill switch |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL`, `KV_REST_API_TOKEN` from the Vercel integration) | Upstash Redis (optional: without it, Postgres does limits and cache) |
| `QSTASH_URL`, `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY` | Upstash QStash (optional: without it, background work runs in-process) |
| `WORKER_BASE_URL` | Where QStash delivers; empty on Vercel means the production domain |

| Script | What it does |
|---|---|
| `npm test` · `npm run typecheck` · `npm run lint` | Unit tests, types, lint (also in CI) |
| `npm run eval:kb` · `npm run eval:jobs` · `npm run eval:agent` | Model evals against the real agent |
| `npm run check:agent` | The MCP guide's part 5 checks |
| `npm run e2e -- <url>` | The live end-to-end journey (also run by GitHub after each deploy) |
| `npm run qstash:schedule -- <https url>` | Creates the 5-minute QStash schedule for the worker sweep (run once) |
| `docker compose up --build` | Run the app in Docker |
| `npm run hash:password` | Prints the scrypt hash for `DEMO_PASSWORD_HASH` |
| `npm run user:add -- <name> <user\|admin>` | Creates an account (scrypt hash); a generated password goes to `.env.local`, never printed |

```
src/
  app/            pages and API routes (chat, conversations, feedback, dashboard, login, me)
  components/     ChatApp, MessageBubble, AgentTrace, JobCard, Dashboard, ThemeToggle
  server/
    agent/        run.ts (agent loop), prompts.ts, grounding.ts, guardrails.ts
    jobs/         mcp.ts (allow-listed client), resume.ts, rank.ts, index.ts (find_jobs)
    llm/          gemini.ts (streaming, retries, stand-in model, abort, cost)
    worker/       background handlers (summary, sentiment fallback, outbox, sweep)
    queue.ts      QStash publish and signature check · redis.ts · cache.ts · limits.ts
    security.ts   scrypt, HMAC, origin check · env.ts (Zod) · dashboard.ts
db/               SQL migrations
evals/            routing and safety cases, results
scripts/          migrate, ingest, evals, checks
assets/flows/     the five submitted flowcharts
```

## 15. Known limits

| Limit | Status |
|---|---|
| **Gemini free tier: 15 requests a minute and 500 a day per model, shared by all users** | **Open, the biggest risk.** About 6 to 7 messages a minute, and roughly 200 messages a day, before the planner model runs out; after that the slower stand-in model answers (about 5 s per call) and some plans fall back to a KB-only answer. Fix: a billed key (about $0.002 a message), expected from Alumnx. |
| Jobs found only by keyword search show "Company not listed" | Open: the portal's keyword tool returns no company name. Resume searches usually do. |
| Ranking weights are reasoned, not tuned on labelled data | Open, deliberate: no labelled matches exist. Tested on fictional resumes (`npm run eval:jobs`); Gemini writes the reasoning. |
| Follow-up suggestions can propose a question the KB cannot answer | Open: the planner does not see the KB. The grounding check then declines honestly. |
| Admin sample button is open to anyone with the link | Deliberate for judging; see Security. Set `DEMO_ADMIN_BUTTON=false` to remove it. |
| Logo source is 191×82 px | Shown at ≤32 px tall so it stays sharp; an SVG from Alumnx would allow larger use. |
| Worker shares the codebase with the web app | By choice: it is a separate function with its own limits; `WORKER_BASE_URL` moves it to its own deployment without code changes. |
| Free-tier Gemini may use prompts to improve Google's products | Open: contact details are stripped first; a paid key stops this use. |
| Scanned PDFs | **Fixed:** Gemini reads the page images. |
