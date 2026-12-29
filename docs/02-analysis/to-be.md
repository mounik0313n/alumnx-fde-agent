# To-be: the target state on 3 Jan 2027

What "done" looks like. The how is in [architecture.md](../03-architecture/architecture.md).

## The product, from a user's side

1. **A judge opens the live URL** and signs in with the demo login shown on the login page.
2. **They ask about Alumnx:** "What programs do you offer?", "How much is the placement plan?", "When does the next cohort start?"
   - Answers are correct, show their KB source, and stream in within about 3 seconds.
   - Follow-up questions work.
3. **They ask something the KB doesn't cover** ("Do you offer EMI?"). The bot says honestly that it doesn't know and points to support@alumnx.com.
4. **They attach a resume.**
   - Live progress shows: "Reading resume… Found 31 jobs… Ranking…".
   - Then a profile summary and **6 job cards**: score, experience fit, why it fits, skill gaps, and **View job ↗**.
   - "Which skills should I highlight?" is answered from the profile.
5. **They rate replies** with 😊 😐 😞, see the token and cost breakdown on each reply, and the conversation total in the header.
6. **They log out and back in.** All their chats are in the list with full history.
7. **They open `/dashboard`** and see:
   - question categories
   - sentiment, with human and AI shown separately
   - feedback sources
   - token and cost trends, and cost by stage
   - job click-through rate
   - how often the AI's sentiment agrees with users' ratings
   - the conversations table, with a detail view per conversation

## The engineering, from a reviewer's side

| Area | Target |
|---|---|
| Code | TypeScript strict, small modules (see the repo layout in architecture.md §15), Zod schemas at every boundary |
| Agent | Planner and composer agents with typed tools, a grounding check, and fallback models |
| Data | Postgres with Drizzle migrations, pgvector HNSW and full-text indexes, everything filtered by user |
| Caching and limits | Upstash Redis: rate limits, daily budgets, answer and MCP cache, locks |
| Security | Every control in [threat-model.md](../04-security/threat-model.md) in place, **keys rotated after development** |
| Cost | Every model call logged, cost per stage on the dashboard, expected under **$5 for the whole hunt** (see [cost-model.md](../06-cost/cost-model.md)) |
| Quality | Unit tests, 30-question RAG eval, 40-case planner eval, job-ranking checks, Playwright smoke test on the live URL; the report goes in the README |
| Operations | `/api/health`, structured logs, Vercel instant rollback, a written runbook |
| Docs | README (run, architecture, decisions, results), decision records, this docs folder |
| Delivery | Architecture form submitted (2 Jan), app deployed, repo public, video uploaded, deliverables form submitted (3 Jan) |

## Definition of done

**The product works:**
- [ ] Every P0 requirement in [requirements.md](../01-requirements/requirements.md) passes its acceptance check **on the live URL**.
- [ ] The eval report meets its targets: ≥ 90% facts correct, 6/6 refusals, and no job outside the experience range in the top 3.

**It's safe:**
- [ ] No secrets in the Git history (gitleaks clean). Keys rotated after development.

**It's delivered:**
- [ ] README tested on a clean clone.
- [ ] Video is 2–3 minutes, shows no keys, and is viewable by anyone with the link.
- [ ] Both forms submitted, and screenshots of the confirmations saved in `docs/10-delivery/`.
