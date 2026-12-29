# Gap analysis: as-is to to-be

Each gap lists the work needed, a rough effort and the priority tier from [build-plan.md](../10-delivery/build-plan.md):
- **P0:** without it the submission fails or loses major points.
- **P1:** it makes the product production-grade.
- **P2:** polish; cut it first if time runs out.

| # | Gap | Work needed | Effort | Tier |
|---|---|---|---|---|
| G-01 | No project, repo or CI | Next.js app setup, Git repo, GitHub, CI workflow (types, lint, tests, gitleaks) | 1.5 h | P0 (CI: P1) |
| G-02 | No database schema | Drizzle schema for 12 tables, migrations, indexes | 1.5 h | P0 |
| G-03 | KB not indexed | Ingest script: split by headings, rewrite table rows as sentences, embed, store | 2 h | P0 |
| G-04 | No chat backend | Planner, executor, composer, streaming, usage logging | 4 h | P0 |
| G-05 | No grounding check | Citation validation and safe refusal | 1 h | P1 |
| G-06 | No resume handling | File checks, parsing, personal-data removal, profile extraction | 2.5 h | P0 (personal-data removal: P1) |
| G-07 | No job matching | MCP client and guard, Markdown parser with tests, rule scores, Gemini re-rank, job cards | 4 h | P0 |
| G-08 | No UI | WhatsApp-style chat, chat list, attach button, feedback, cost popover, login | 5 h | P0 |
| G-09 | No feedback or sentiment | Feedback API; AI sentiment run after the reply, plus the sweep | 1.5 h | P0 |
| G-10 | No dashboard | SQL queries and charts | 4 h | P0 |
| G-11 | No Redis | Upstash sign-up; rate limit, budget, cache and lock helpers | 2 h | P1 |
| G-12 | No reliability layer | Retries, fallback models, circuit breaker, idempotency, health endpoint | 2 h | P1 |
| G-13 | No tests or evals | Unit tests, eval sets and runner, report | 4 h | P1 (a basic RAG eval: P0 for the 25-point area) |
| G-14 | Not deployed | Vercel project in Singapore, environment variables, migration, ingest, seed, smoke test | 1.5 h | P0 |
| G-15 | Keys not rotated | New Gemini key, Neon app role and password, new MCP link if the portal allows | 0.5 h | P1 (before going public) |
| G-16 | No README or video | README with architecture, decisions and eval results; record and edit the video | 3 h | P0 |
| G-17 | Architecture form not submitted | Screenshots or link, then submit | 0.25 h | **P0, due 2 Jan** |
| G-18 | Open questions unanswered | Ask the 3 questions in the WhatsApp group | 0.1 h | P1 |

**Total: about 45 hours of work in about 4.5 days.** With AI-assisted coding that's achievable, but only if P2 items are cut first and nothing has to be rebuilt.
