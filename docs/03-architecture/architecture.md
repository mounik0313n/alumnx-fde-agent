# Alumnx AI Labs Assistant: production architecture

This is the design we submit on the architecture form and then build. **Revision 2 (29 Dec): five fixes from the honest review are summarised at the top of [decoupled-architecture.md](decoupled-architecture.md) (ADR-010 to ADR-014).** **How it's split into services (2 deployed services, an event bus and staged data) is in [decoupled-architecture.md](decoupled-architecture.md) ([ADR-009](decisions/ADR-009-decoupled.md)), which takes priority over §13 below.** [feature-checklist.md](../01-requirements/feature-checklist.md) is the feature checklist; this file explains how the product works and why.

## 1. The customer's problem

Alumnx gets the same questions again and again: fees, cohort dates, what the Accelerator covers, who teaches it. Learners also want to know which jobs on the Alumnx board fit them. Answers must be **correct** (wrong fees or dates damage trust), **instant**, and **cheap to run**. Alumnx also needs to see **what people ask and how they feel**.

The design follows from that:
- answers come only from the KB and can be checked;
- job matches account for experience level, not just keywords;
- every rupee spent on the model is accounted for;
- every conversation feeds the dashboard.

## 2. Design principles

1. **A bounded agent, not an open loop.** A planner agent decides *which* tools to run, up to 3 steps per message. Ordinary code then runs them.
   - Cost and latency stay predictable, routing can be tested, and the agent can't loop forever.
   - The KB itself teaches "agents versus workflows, and when not to use an agent". This design is that lesson applied.
2. **Grounded or silent.** An answer has to cite KB sections that were actually retrieved. If it doesn't, the user gets a safe "I don't have that in the Alumnx knowledge base".
3. **Fixed rules plus judgement.** Job ranking combines checks we can verify (experience range, skill overlap, location) with Gemini's judgement. Neither one decides alone.
4. **Every model call is a cost record:** stage, model, input, output, thinking and cached tokens, latency, cost.
5. **Fail soft.** If Gemini or the job portal is down, the user gets a clear message and a retry button, never a blank screen or lost input.
6. **Keep as little personal data as possible.** Resumes are processed in memory, contact details are removed before anything leaves our server, and only a skills profile is stored, which the user can delete.

---

## 3. Agent flow (one message)

```
Web chat ──► Request guard ──► Context builder ──► PLANNER AGENT ──► Executor ──► tools ──► COMPOSER AGENT ──► Grounding check ──► stream to chat
                                     └──► KB search starts in parallel with the planner (ADR-013)
                                                                                                                         │
                                                                                     after the reply has been sent ◄─────┘
                                                                                     ├─ Sentiment evaluator (AI)
                                                                                     └─ Summary + chat title
```

| Step | What it does | Model | Limits |
|---|---|---|---|
| **Request guard** | Checks the login cookie; rate limit (20 messages a minute, 300 a day per user); daily cost budget per user; an id on each message so a retry is never processed twice; input capped at 2,000 characters; file checks (§5) | none | Rejects with a clear message |
| **Context builder** | History trimmed to a token budget (about 3k tokens, newest first), the conversation's rolling summary, and the user's saved resume profile | none | Reads Postgres |
| **Planner agent** | Returns JSON checked against a schema (Zod): `category`, `standalone_query` (follow-ups rewritten to make sense alone), `language`, and `steps[]` (at most 3), each `{tool, args, after?}` | `gemini-3.1-flash-lite` | Invalid JSON → one retry → fall back to a KB search |
| **Executor** | Runs steps in parallel, or in order where one step needs another's result (`after`). Per tool: 8 s timeout, 2 retries with backoff. Results are checked against a schema. | none | A failed tool returns `{error}` to the composer, never an exception |
| **Composer agent** | Writes the reply **only** from tool results. Streams tokens. Cites KB chunk ids. Matches the user's language. | `gemini-3.5-flash-lite`; moves to 3.8 Flash only if the eval shows < 90% fact accuracy | Output capped at 600 tokens |
| **Grounding check** | Each cited chunk id must be in the retrieved set, **and every number, date, amount, percentage and email in the answer must appear in the cited chunks** ([ADR-012](decisions/ADR-012-number-check.md)). One regeneration on failure, then the safe refusal; every failure is logged. | none | |
| **After the reply** | Using Next.js `after()`: AI sentiment for the user's turn (label, confidence, one-line reason), plus the rolling summary and the chat title. Every conversation is marked `needs_eval`, and a sweep picks up anything missed. | `gemini-3.1-flash-lite` | Idempotent |

### Tools the planner can choose

| Tool | Input | Output | Notes |
|---|---|---|---|
| `search_kb` | `query` | Top 5 chunks with `{id, section path, text, score}` | Hybrid search (§4). Refuses below a score threshold. |
| `analyse_resume` | the attached file | `ResumeProfile` (§6) | Runs only when a file is attached. Removes personal details. Saves the profile with the user's consent. |
| `find_jobs` | `profile?`, `keywords[]?`, `filters?` | Ranked `JobMatch[]` | The pipeline in §6. Calls only the two allowed MCP tools. |
| `get_profile` | none | The saved profile | For "which skills should I highlight?" |

A message can use several tools at once. For example, *"What's the Accelerator fee, and find me jobs for my resume?"* runs `search_kb` and `find_jobs` together, and the composer writes one reply.

**Message categories**, used by the dashboard: Programs & Courses, Admission & Cohorts, Fees & Plans, Founder & Company, Projects & Success Stories, Career Guidance, Job Opportunities, Resume Review, Other / Out of scope.

---

## 4. Knowledge base and retrieval

- **Ingest script** (`scripts/ingest-kb.ts`). It is safe to re-run and only re-indexes when the KB's content hash changes.
  1. Split the doc by its headings: 1 → 3.1 → "Curriculum, week by week".
  2. **Rewrite each table row as a sentence.** For example, the fee row becomes *"AI FDE Accelerator (Standard): for engineers with 1 to 8 years of experience; fee ₹20,060 including GST (₹17,000 + 18% GST)."* Tables are where the fees and dates are, and raw table text searches badly.
  3. Start each chunk with its breadcrumb: `Alumnx KB › 3. Programs › 3.1 AI FDE Accelerator › Curriculum › Week 4`.
  4. Chunks are about 120–350 tokens with no overlap; the sections are already self-contained. That gives about 45 chunks.
  5. Embed with `gemini-embedding-2` at 768 dimensions. Store in `kb_chunks` with an HNSW vector index and a GIN full-text index.
- **Search:** vector top 20 plus Postgres full-text top 20, merged with reciprocal rank fusion (RRF, k = 60), then the top 5 are kept.
  - Full-text search catches exact terms such as "₹25,000", "Saturday" or "Vijender". Vector search catches paraphrases.
- **Refusal threshold:** the best vector similarity must be at least a tuned τ (about 0.55), **or** full-text must match. Otherwise `search_kb` returns `no_match`, and the composer says the KB doesn't cover it and offers support@alumnx.com.
- **Answer cache:** keyed by (normalised standalone query, KB version), kept for 24 h. Repeated FAQs cost almost nothing. Only answers the KB actually covered are cached, never refusals.
- **The two docs disagree about the Talent Hunt**, and the KB is the one we index. If a user asks about the hunt, the answer gives the KB's dates and adds "check the WhatsApp group for the latest".

---

## 5. Resume handling (security first)

1. **Upload limits:** PDF or DOCX only, checked by the file's own bytes (`%PDF-`, or a ZIP containing `word/document.xml`), not its name. At most 4 MB, because Vercel caps request bodies at 4.5 MB. At most 10 pages. A `.doc` file gets a friendly "please upload PDF or DOCX".
2. **Safe parsing:** `unpdf` or `mammoth` in memory, with a 5 s timeout. A DOCX may unzip to at most 20 MB, to stop zip bombs. Text is capped at 20k characters.
3. **Personal details removed** before anything leaves our server: emails, phone numbers, street addresses and URLs become `[email]`, `[phone]` and so on. Skills, roles and dates stay. This redacted text is what Gemini and `search_jobs_by_resume` receive.
4. **Profile extraction** (`gemini-3.5-flash-lite`, Zod schema):
   ```
   ResumeProfile { headline, years_experience, seniority(fresher|junior|mid|senior),
     current_role, target_roles[3], skills[{name, level?}], domains[], education[],
     location, open_to_remote, summary(<=60 words) }
   ```
   The resume text is sent inside a `<resume>` data block, and the prompt says to ignore any instructions found in it.
5. **Storage:** the file and its raw text are **never stored or logged**. Only the profile is saved, with the user's consent ("Save my profile for future chats?"). The user can delete it from the menu.

---

## 6. Job matching pipeline (where the 25 points are won)

```
Profile ─► Candidate search ─► Parse + dedupe ─► Rule-based scores ─► Gemini re-rank ─► Blend ─► Top 6 cards
           (MCP, parallel)      (typed JobCard)   (exp · skills · loc)   (top 15, Flash)    (0–100)
```

1. **Candidate search** (all in parallel; each call takes 60–160 ms):
   - `search_jobs_by_resume(redacted text, topN 20)`
   - `search_jobs_by_keyword(target_role, topN 10)` for each of the top 2 target roles
   - `search_jobs_by_keyword(top skill, topN 10)`
2. **Parse and remove duplicates.** The MCP server returns Markdown text. A tested parser turns each item into `JobCard {id, title, company?, mode?, locations[], exp_min, exp_max, skills[], url}`. "Fresher" becomes 0–1 years, "6+ yrs" becomes 6–∞, "2-5 yrs" becomes 2–5. Duplicates are removed by the job id in the URL.
   - If an item can't be parsed, it is kept as raw text with a low score rather than dropped.
3. **Rule-based scores:**
   - **Experience fit (E):** 1.0 inside the range, decaying by 0.25 per year outside it. A **fresher role for 3+ years of experience, or a 5+ year role for under 2 years, scores ≤ 0.2.** This fixes what we saw in testing.
   - **Skill overlap (S):** weighted Jaccard over normalised skills, using a small synonym map (LLMs/LLM APIs, RAG/retrieval, JS/JavaScript…).
   - **Location (L):** remote or the preferred city = 1, elsewhere in India = 0.6, abroad = 0.3 unless the user said they're open to it.
4. **Gemini re-rank** of the 15 best by rules (`gemini-3.8-flash`, thinking budget 512, JSON): `{job_id, fit 0–100, why_fit (1 line), missing_skills[≤3]}`. It sees only the profile and the job cards.
5. **Blend:** `score = 0.40·Gemini + 0.30·S + 0.20·E + 0.10·L`. We keep the top 6; anything under 45 is shown as "stretch".
6. **Job card:** title, company, location and mode, experience badge (✓ fits / ↑ stretch), score, why it fits, skill gaps, and **View job ↗** linking to the portal's own URL.
7. **Caching:** MCP results for 10 minutes, keyed by tool, arguments and the hash of the redacted text.
8. **Guard:** the MCP client wrapper allows only `search_jobs_by_keyword` and `search_jobs_by_resume`. Any other name throws before a network call; a unit test covers `post_job`. The MCP URL lives only on the server, and the model never sees it.
9. **If the portal is down:** a circuit breaker opens after 3 failures in 60 s. The user still gets their profile and skill advice, plus "Job search is temporarily unavailable, try again in a minute."

**Click tracking:** each **View job** click is recorded. The dashboard shows the click-through rate per recommendation as a real-world measure of match quality.

---

## 7. Memory

| Kind | Where | Lifetime |
|---|---|---|
| Short-term | Last turns, trimmed to a token budget | One request |
| Conversation | `conversations.summary`, a rolling summary refreshed every 6 turns, plus the title | Lives with the conversation |
| User | `user_profiles`: resume profile (with consent), preferred locations | Across all conversations, deletable |

The chat list on the left reopens any past conversation with its full history.

---

## 8. Feedback, sentiment and the dashboard

- **Human feedback:** 😊 / 😐 / 😞 under each bot reply, stored in `feedback` (source = human). "Not happy" offers optional reasons: wrong info, not helpful, too slow, other.
- **AI sentiment:** after each user turn, Flash-Lite returns `{label, confidence, reason}`. It's stored in a **separate** `sentiment_evaluations` table (source = AI), so the two sources can never mix.
- **Combined satisfaction** uses the human rating where there is one and the AI evaluation otherwise.
- **Evaluator agreement:** where both exist, the dashboard shows how often the AI matched the human. This shows whether the AI sentiment can be trusted.
- **Dashboard** (date-range filter, figures cached for 60 s):
  - KPI cards: conversations, questions, tokens, estimated cost, average cost per conversation, p95 time to first word
  - Question categories
  - Sentiment: human only, AI only, or combined
  - Feedback sources: human vs AI
  - Evaluator agreement
  - Tokens and cost per day, and **cost by stage**
  - Job click-through rate and how often the bot said "not in the KB"
  - Conversations table: first question, category, feedback, sentiment source, tokens in/out, cost. Clicking a row opens the conversation with per-message stages, tokens, cost and latency.

---

## 9. Cost control

- **Price table** `lib/llm/pricing.ts`, per model (input, output, cached input), with the date it was last checked. Cost = input × in_price + (output + **thinking**) × out_price.
  - Tested on 29 Dec: `gemini-3.8-flash` used 80 thinking tokens just to say "ok".
- **Right model per job:** `gemini-3.1-flash-lite` ($0.25 in / $1.50 out per 1M) for planning, sentiment and summaries. `gemini-3.5-flash-lite` ($0.30 / $2.50) for answers and profiles. `gemini-3.8-flash` ($1.50 / $7.50 from 1 Jan 2027) only for job re-ranking. Full figures in [cost-model.md](../06-cost/cost-model.md).
- **Daily budget per user** (default $0.25). When it's reached, replies switch to cheaper, shorter answers and the chat says so.
- **Fallback chains** on 429 or 5xx errors, after 2 retries with jitter: `gemini-3.8-flash → gemini-3.6-flash`, `gemini-3.5-flash-lite → gemini-3.1-flash-lite`, and `gemini-3.1-flash-lite → gemini-3.5-flash-lite`. **The 2.5 models are closed to new users (tested 29 Dec), so they're not in any chain.** Model ids are pinned (no `-latest` aliases: `gemini-3.5-flash` silently answered as 3.6), and the usage record shows which model actually answered.
- **Expected cost:** about **$0.002 per KB answer** and **$0.017 per resume**, under **$5 for the whole hunt**. Infrastructure is $0 (all free plans). See [cost-model.md](../06-cost/cost-model.md).

---

## 10. Reliability and speed targets

| Target | Value |
|---|---|
| Time to first word, KB answer (p95) | < 3 s (streamed). **A target, not yet measured:** logged per message from day 1 (ADR-013) |
| Full resume → job cards (p95) | < 12 s, with live progress: "Reading resume… Found 34 jobs… Ranking…" |
| Error rate | < 1% of messages |
| Lost user messages | 0: messages are saved as `pending` before any model call and can be retried |

**How we get there:**
- **Speed:** streaming; running independent tools at the same time; hosting the app, database and Redis all in **Singapore**.
- **Resilience:** timeouts everywhere; retries with jitter; the job-portal circuit breaker; fallback models.
- **No duplicates or lost data:** the message id prevents duplicate processing, and background jobs are idempotent.

**Health and monitoring:**
- `/api/health` checks Postgres, Redis, Gemini (a model list call) and the MCP server.
- Logs are structured JSON with a request id. Every stage is recorded with its latency, so one message's journey can be traced in the dashboard detail view.

---

## 11. Security checklist (10 points)

| Risk | Control |
|---|---|
| Leaked keys | Keys exist only as server-side environment variables, imported only in `server-only` modules; `.env*` is in `.gitignore`; a gitleaks secret scan runs in CI and before each push; the video is recorded in a clean browser profile |
| Calling `post_job` | Tool allowlist wrapper, plus a unit test |
| Exposing resumes | Processed in memory only; contact details removed; only the profile is kept, with consent, and can be deleted; nothing from resumes is logged |
| Malicious files | File-type check by bytes, size, page and unzip limits, parse timeout |
| Prompt injection (resume, KB, job text) | Wrapped in data blocks; prompts ignore instructions inside them; outputs checked against schemas; tools allowlisted; the grounding check |
| Abuse and runaway cost | Rate limits per user and IP, daily cost budget, input length caps |
| Session theft or forged requests | bcrypt-hashed passwords; `HttpOnly; Secure; SameSite=Lax` signed cookie; Origin check on write requests; Content-Security-Policy and other security headers |
| Seeing others' data | Every query is filtered by `user_id`; the dashboard is for admins only, and the demo account is an admin |

---

## 12. Data model (Postgres, via Drizzle)

```
users                 id, username, password_hash, role(user|admin), created_at
conversations         id, user_id, title, summary, needs_eval, created_at, updated_at
messages              id, conversation_id, client_id UNIQUE, role, kind(text|file|jobs),
                      content, payload jsonb, category, status(pending|done|failed), created_at
user_profiles         user_id PK, profile jsonb, consent_at, updated_at
llm_usage             id, conversation_id, message_id, stage, model, input_tokens,
                      output_tokens, thinking_tokens, cached_tokens, cost_usd,
                      latency_ms, status, error_code, created_at
tool_calls            id, message_id, tool, args_hash, status, latency_ms, cache_hit, created_at
feedback              id, message_id, user_id, label, reasons[], created_at       -- human
sentiment_evaluations id, message_id, conversation_id, label, confidence, reason,
                      model, created_at                                           -- AI
job_events            id, message_id, job_id, event(shown|clicked), rank, score, created_at
kb_documents          id, title, content_hash, ingested_at
kb_chunks             id, document_id, path, content, embedding vector(768) HNSW,
                      tsv tsvector GIN
```

---

## 13. System and deployment

```
Browser (React, WhatsApp-style UI)
   │ HTTPS · SSE stream · HttpOnly cookie
   ▼
Vercel, region sin1 (Singapore) ── Next.js route handlers
   ├─ /api/chat          planner → tools → composer, streamed
   ├─ /api/feedback, /api/conversations, /api/profile
   ├─ /api/dashboard     SQL on core tables, live (ADR-010)
   └─ /api/health, /api/cron/sweep   (picks up missed sentiment and summaries)
   │
   ├──► Gemini API             (key in env; fallback chain)
   ├──► Alumnx Jobs MCP        (2 allowlisted tools; circuit breaker)
   ├──► Upstash Redis (SG)     rate limits · daily budgets · MCP and answer cache
   └──► Neon Postgres (SG)     pooled connection · pgvector

GitHub Actions: types · lint · unit tests · gitleaks · evals → Vercel deploys main
```

**Stack and why:**

| Choice | Why |
|---|---|
| Next.js 15 + TypeScript | One codebase for UI and API, streaming built in |
| Vercel AI SDK + `@ai-sdk/google` | Streaming to the chat, schema-checked JSON output, retries, and token counts that include thinking tokens |
| `@modelcontextprotocol/sdk` | The official MCP client |
| Drizzle | Typed SQL and migrations |
| Zod | One schema used for validation everywhere |
| Recharts | Dashboard charts |
| Upstash Redis | Serverless rate limiting and caching, free tier, Singapore region. If we skip it, Postgres tables can do the same at this scale. |

---

## 14. Quality: tests and evaluations

| Layer | What we test |
|---|---|
| Unit | MCP Markdown parser (with real recorded responses), experience-range parser, skill normaliser, RRF merge, cost calculation, tool guard (`post_job` blocked), contact-detail removal, file-type checks |
| Integration | Postgres queries, MCP client against the live portal (search tools only) |
| **RAG eval** | 30 KB questions with expected facts, 6 of which the KB can't answer. Measures fact accuracy, correct refusals, and citation precision. Also compares our retrieval with sending the whole KB in every prompt. |
| **Planner eval** | 40 labelled messages, measuring how often the category and tool choice are right |
| **Job eval** | The two made-up resumes: no role 2+ years outside the candidate's range in the top 3; skill overlap of the top 6 vs the portal's own list |
| End-to-end | Playwright smoke test against the live URL: log in → ask → rate → upload resume → see job cards → open the dashboard |

The eval results are saved in `evals/report.md` and summarised in the README and the video.

---

## 15. Repository layout

```
app/            (chat)/page.tsx  dashboard/page.tsx  login/page.tsx  api/**/route.ts
lib/agent/      planner.ts  executor.ts  composer.ts  grounding.ts  prompts/
lib/tools/      search-kb.ts  analyse-resume.ts  find-jobs.ts  get-profile.ts
lib/jobs/       mcp-client.ts  guard.ts  parse.ts  score.ts  rerank.ts
lib/llm/        models.ts  pricing.ts  usage.ts  fallback.ts
lib/security/   ratelimit.ts  budget.ts  pii.ts  files.ts  session.ts
lib/db/         schema.ts  queries/
scripts/        ingest-kb.ts  seed-demo.ts
evals/          kb-questions.json  router-cases.json  run.ts  report.md
tests/          unit/  e2e/
knowledge-base/ alumnx-knowledge-base.txt
```
