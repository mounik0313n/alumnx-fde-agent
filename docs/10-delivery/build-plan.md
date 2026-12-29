# Build plan (29 Dec → 3 Jan)

**Rule: every day ends with something deployed that works end to end.** If something has to be cut, the product still works.

## Priority tiers

| Tier | Meaning | Items |
|---|---|---|
| **P0** | Without it we fail or lose major points | KB chat with memory, cost per stage and chat list · resume → MCP → our own ranking → job cards · feedback, AI sentiment and dashboard · login and demo account · deploy · README · video · both forms |
| **P1** | What makes it production-grade | Grounding check (P0 for the number check) · phase 2 worker service + QStash · Redis (rate limits, budgets, caches) · retries and fallbacks · circuit breaker · contact-detail removal · CI with gitleaks · RAG eval · key rotation |
| **P2** | Polish, cut first | Planner and job evals beyond the basics · Playwright end-to-end · Ops tab · job click-through · AI–human agreement · "Not happy" reasons · live progress messages |

**Cut order if we fall behind:** P2 from the bottom up → **phase 2 (separate worker service + QStash) is the first P1 item to drop; the worker code still runs inside web** → circuit breaker → answer cache → the planner (fall back to keyword routing).
**Never cut:** our own job ranking, the number check, the live dashboard, the "not in the KB" refusal, cost per stage, separating human and AI sentiment, keys kept out of the code.

## Day by day

| Day | Goal | Tasks | Done when |
|---|---|---|---|
| **Tue 29 Dec** (evening) | Foundation | ✅ Requirements, design and docs · ✅ Gemini, Neon and MCP verified · Upstash Redis + QStash sign-up · **monorepo** (pnpm workspaces: apps/web, apps/worker, packages/*), own Git repo, docker-compose, CI skeleton with boundary lint rules · Drizzle schemas raw/core/kb (mart deferred, ADR-010) · KB ingest script · write the 30 eval questions | `npm run ingest` fills `kb_chunks`; a search script returns the right chunks for 5 test questions |
| **Wed 30 Dec** | KB chat end to end | **Morning: eval A (hybrid search) vs B (whole KB) and pick (ADR-014)** · planner with search started in parallel (ADR-013) · search_kb, composer · grounding check **with the number check (ADR-012)** · **time-to-first-word logging** · streaming chat API · usage logging · login, sessions, demo seed · basic WhatsApp UI with chat list and history · **first Vercel deploy** · **submit the architecture form** | On the live URL: log in, ask, follow-up, refusal, cost per stage in ⓘ, history survives logging out; **measured p95 time to first word recorded** |
| **Thu 31 Dec** | Resume → jobs | File checks and parsing · contact-detail removal · profile · MCP client and guard · Markdown parser with tests · rule scores · re-rank · blend · job cards · get_profile · Redis rate limits, budgets and caches | On the live URL: upload Riya's PDF → 6 ranked cards, none a fresher role; the DOCX works too |
| **Fri 1 Jan** | Feedback, sentiment, dashboard | Feedback UI and API · outbox + worker handlers run **inside web via `after()`** (sentiment, summary) · dashboard **reads core tables live** (ADR-010) · **phase 2 only if all P0 items are live: separate worker service + QStash (ADR-011)** · summaries and titles · dashboard (all P0 charts and the conversations table with detail view) · retries and fallbacks · health endpoint | The dashboard shows real numbers from today's test chats, with human and AI clearly separate |
| **Sat 2 Jan** | Prove it | RAG, planner and job evals → report · fix what the evals find · security headers · **rotate the keys** · Playwright smoke test · seed demo data · ask the open questions in the group | Eval targets met; `/api/health` all green; gitleaks clean |
| **Sun 3 Jan** | Ship | README (run, architecture, decisions, eval results, costs) · record the video (≤ 3 min) · fresh-clone test of the README · **submit by 21:00 IST** (3 h buffer before 23:59) | Confirmation screenshots saved |

**Daily habit:** 10 minutes at the end of each day to update [progress-log.md](../updates/progress-log.md) and redeploy.
