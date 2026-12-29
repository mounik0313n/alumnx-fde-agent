# Built vs the submitted architecture (re-checked 30 Dec, after the redesign)

Each claim from the architecture form, and what is actually live.

| Submitted | Built | Match |
|---|---|---|
| A guard checks login, rate limits, the daily cost budget and the file type | Same. 8 messages a minute per user, $1 a day per user on production, PDF/DOCX by magic bytes, 5 MB | ✅ |
| Loads recent chat, a summary of older messages and the saved resume profile | Same. Summary every 6 messages; profile via the `get_profile` tool | ✅ |
| A planner works out the question type and which tools to call, at most three | Same, on every message (ADR-016). It also rewrites follow-ups, picks job keywords and scores sentiment | ✅ |
| Tools: search_kb, analyse_resume, find_jobs, get_profile | Those four plus `recall_jobs` (jobs already shown in the chat) | ✅ more |
| KB search starts at the same time as the planner | The composer itself starts at the same time and is released or cancelled by the plan | ✅ stronger |
| Composer on Gemini 3.5 Flash Lite | Gemini 3.1 Flash Lite; 3.5 is the stand-in (3.5 was overloaded on 30 Dec) | ⚠️ changed, ADR-015 |
| Resume reading on Gemini 3.5 Flash Lite | Gemini 3.1 Flash Lite (same model as the composer, same reason); Gemini reads scanned PDFs as images | ⚠️ changed, ADR-015 |
| Each tool: 8 s timeout and 2 retries | MCP calls: 8 s, 2 retries with backoff, plus a circuit breaker. Planner 6 s; resume parsing 8 s with a retry | ✅ |
| Code checks every cited source was retrieved and every number, date and fee appears in it; one retry, then a safe refusal | Same (ADR-012). Unknown citation labels are dropped rather than refusing a correct answer | ✅ |
| Hybrid search, top 5; day-1 test against the whole KB, keep the more accurate | Tested: whole KB 21/24 vs hybrid 18/24. Whole KB ships; hybrid remains behind `KB_MODE=hybrid` | ✅ as promised |
| 4 MCP searches, dedupe, rule scores, Gemini 3.8 Flash re-ranks the top 15, 40/30/20/10 blend | Same. Keyword-only searches when the user names a role. 3.8 is raced by the chat model after 3 s | ✅ |
| Only search_jobs_by_resume and search_jobs_by_keyword; post_job blocked in code | Same: an allowlist throws on any other tool | ✅ |
| Worker code separate; message and event saved in one write; runs after the reply for now, own service later | Same. Phase 2 service not deployed | ✅ phase 1 |
| Dashboard reads live tables; every model call logged with stage, model, tokens, cost and time | Same | ✅ |
| Next.js 15 | Next.js 16 | ⚠️ newer |
| Vercel AI SDK | Not used: Google's own `@google/genai` SDK directly (fewer layers, full access to Gemini settings) | ⚠️ changed |
| Upstash Redis for rate limits and caching; QStash later | Postgres queries for limits (enough at this scale); no Redis; QStash is phase 2 | ⚠️ changed, ADR-015 |
| Drizzle | Plain SQL in one schema file | ⚠️ changed, ADR-015 |
| Zod | Validates every environment variable when the server starts (`src/server/env.ts`, `src/instrumentation.ts`): a missing secret stops start-up and is named in the log, never printed | ✅ (was unused until 30 Dec) |
| GitHub Actions runs tests and a secret scan on every push | CI: types, lint, 50 unit tests, dependency audit, **Gitleaks over the whole history**, Docker build and start. Plus **E2E (live)**: 25 checks against production after every deploy and daily | ✅ (secret scan added 30 Dec) |
| Docker Compose runs it locally | `docker compose up --build` (Dockerfile, standalone Next.js server, non-root user); CI builds and starts the image on every push | ✅ (added 30 Dec) |
| Hosted on Vercel in Singapore | `vercel.json` regions `sin1` | ✅ |
| Gemini Embedding 2 for KB search | Used to index the KB; used live only in hybrid mode | ⚠️ |
| About $0.002 per answer, $0.017 per resume, free plans | About $0.002 per answer, about $0.003 per job search. Free plans, but the Gemini free tier allows only 15 requests a minute per model | ⚠️ capacity |
| 30-question KB test, job ranking test, response time on every message | Same: `npm run eval:kb`, `npm run eval:jobs`, `npm run check:agent`; time to first word stored per message | ✅ |

## Added after the submission (not in the form)

| Added | Why |
|---|---|
| Roles: **Candidate** and **Admin**, one-click sample sign-in, no password | Judges need instant access; candidates must never see internals. Plan, tools, models, tokens and cost are stripped on the server for candidates (`src/server/visibility.ts`) |
| Every Candidate click is a new private guest account | One shared candidate account would show every visitor's chats to everyone |
| Global daily budget (`GLOBAL_DAILY_BUDGET_USD`) and sign-in throttle | Free guest accounts must not be able to drain the key |
| Dashboard **Behaviour** tab | Drop-off, depth, returning users, first intent, topic flow, resume funnel, follow-up use, mood over time |
| Dashboard **Usage & quota** tab | Gemini requests per model today and this minute against the free-tier limits |
| Token analytics per chat for admins | The form promised "tokens and cost of every answer": shown to admins, not to candidates |

## Honest gaps that remain

- Redis and QStash are still not used (Postgres does rate limits; the worker runs inline). Decision in ADR-015.
- The phase-2 worker service is designed, not deployed.
- The Gemini free tier (15 a minute, 500 a day per model) is the capacity limit until the Alumnx key arrives.

