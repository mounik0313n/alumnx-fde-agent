# ADR-015: Changes made while building (30 Dec)

**Status:** Accepted. Amends ADR-002 (structure), ADR-005 (Redis), ADR-007 (models), ADR-013 and ADR-014.

These came from running the real system, not from the plan.

| Planned | Built | Why |
|---|---|---|
| pnpm monorepo (`apps/web`, `apps/worker`, `packages/*`) | One Next.js 16 app. Boundaries are folders: `src/server/{agent,jobs,llm,worker,db}` | Same separation, far less setup for one person. The worker code is its own folder and can move into a second service in phase 2 without changes. |
| Drizzle ORM | Plain SQL with the Neon client, schema in `db/001_init.sql` | Fewer moving parts. The schema is one readable file. |
| Upstash Redis for rate limits and budgets | Postgres queries (`src/server/limits.ts`) | At this scale one indexed query is enough. Redis stays optional. |
| Hybrid search (top 5) | **Whole KB in the prompt** (`KB_MODE=whole`; hybrid is still in the code) | Day-1 eval (ADR-014): whole KB scored 21/24 facts vs 18/24 for hybrid, both 6/6 correct refusals, with a faster first word. Cost goes from about $0.0008 to $0.0022 per answer. Hybrid missed the cohort dates chunk. |
| Composer on gemini-3.5-flash-lite | Composer and planner on **gemini-3.1-flash-lite**, 3.5 as stand-in | On 30 Dec, 3.5 Flash Lite failed 3 of 4 calls and once took 92 s to the first token. 3.1 gave first tokens in 1.3 to 2 s. |
| `thinkingBudget: 0` everywhere | 0 on 3.1, `thinkingLevel: MINIMAL` on 3.5 | 3.5 Flash Lite rejects a budget of 0 (400 INVALID_ARGUMENT). |
| Planner on every message | **Fast path:** plain questions skip the planner; it runs only for resumes, jobs, skills or follow-up wording. The question type is labelled after the reply, in the same call as sentiment. | The planner added 0.8 to 4.3 s before the first word. Measured first word after the change: 1.3 to 4.3 s, median about 2.6 s (production build, local). |
| Fallback: one stand-in model | Same model again after 0.7 s, then the stand-in; a stream with no first token in 7 s moves on | Gemini 503 "high demand" errors were common on 30 Dec and usually momentary. |
| Grounding: bad citation id means refusal | Unknown ids are dropped; ids like `s3.0-0` are normalised to `s3-0`. Every number, date, fee and email must still appear in valid cited text. | The model mislabelled a correct citation and a correct answer was refused. The safety property is the facts, not the label. |
| Re-rank on gemini-3.8-flash only | 3.8 Flash, with a hedge: if no answer in 6 s, the chat model re-ranks too and the first good result wins | 3.8 returned 503 after 31 s and 3.6 hung past 60 s during the jobs eval. |

## Honest consequences
- Whole-KB mode depends on the KB staying small (about 7,000 tokens). Past about 50,000 tokens, switch `KB_MODE=hybrid`.
- The fast path means the dashboard's question type appears a few seconds after the answer.
- The re-rank often runs on the chat model when 3.8 is overloaded, so ranking quality varies with Google's capacity that day.
