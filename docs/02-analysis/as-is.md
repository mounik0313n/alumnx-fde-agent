# As-is: where things stand (29 Dec 2026, evening)

The honest state, as of today. Everything marked "verified" was actually run; everything else is a plan.

## Summary

**Design: done. Accounts and connections: done and tested. Product: not started.**
- No application code exists yet.
- Nothing is deployed, nothing is on GitHub, the video isn't recorded, and **the architecture form isn't submitted**.
- About 4.5 days remain until 3 Jan, 23:59 IST.

## What exists

| Area | State | Evidence |
|---|---|---|
| Requirements | Done | [requirements.md](../01-requirements/requirements.md), with 40 requirements and IDs |
| Architecture | Designed, not built | [architecture.md](../03-architecture/architecture.md), the diagram page, and the private artifact "Alumnx assistant architecture" |
| Knowledge Base | Downloaded | `knowledge-base/alumnx-knowledge-base.txt`, 30 KB with 6 sections |
| Test resumes | Done | 2 made-up people, each as PDF and DOCX, in `test-data/resumes/` |
| Gemini API | **Verified** | The key works. `gemini-3.8-flash`, `gemini-3.5-flash-lite` and `gemini-3.1-flash-lite` reply. **`gemini-2.5-flash` and `gemini-2.5-flash-lite` return NOT_FOUND ("no longer available to new users")**, even though they appear in the model list; `gemini-embedding-2` returns 768-dimension vectors. |
| Database | **Verified** | Neon project `alumnx-assistant`, Singapore, Postgres 18.7, **pgvector 0.8.7 enabled** |
| Alumnx Jobs MCP | **Verified** | Connected with the official SDK. Found **6 tools**. Both search tools return real jobs in 60–160 ms. **`post_job` was blocked by our guard** before any network call. |
| Secrets | In `.env.local` | Gemini key, MCP link, database URLs, session secret. Kept out of Git by `.gitignore`. |
| Redis (Upstash) | **Not created** | Needs your sign-up |
| Vercel | **Not set up** | Needs your sign-up or login |
| GitHub repo | **Not created** | |
| Application code | **None** | |
| Evals and tests | **None** | |
| README, video | **None** | |
| Architecture form | **Not submitted** | Due 2 Jan |

## What we learned by testing (facts, not assumptions)

1. **The MCP server has 6 tools, not 2:** `match_jobs`, `get_recent_jobs`, `get_alumni_jobs` and `post_job` as well. `post_job` creates a real job posting the moment it's called.
2. **MCP results are Markdown text, with no structured data.** We have to parse them. Keyword results have no company or skills; resume results have no work mode.
3. **The portal's ranking ignores experience level.**
   - For a 3-year AI engineer, it ranked a freshers' trainee role first.
   - For a 1.5-year frontend developer, it suggested 5+ and 5–8 year roles.
4. **"react" returned only 3 jobs.** The job board is small, so keyword search needs several queries.
5. **Gemini 3.8 Flash thinks before it answers:** 80 billed thinking tokens to reply "ok". Thinking must be budgeted per stage.
6. **Gemini prices change mid-hunt.** 3.8 Flash doubles on 1 Jan 2027, to $1.50 per million input tokens and $7.50 per million output tokens (thinking included).
7. **On Gemini's free tier, prompts may be used to improve Google's products.** The paid tier says they aren't.
8. **The two Alumnx docs disagree** about the Talent Hunt dates.
9. **The Desktop is synced to OneDrive.** Anything in the project folder, `.env.local` included, gets copied to OneDrive.
10. **Your home folder `the home folder` is itself a Git repository.** A careless `git add` from the wrong folder could commit things you didn't mean to. The project needs its own repo.

## Risks right now

| Risk | Likelihood | Impact | Note |
|---|---|---|---|
| Not finishing in 4.5 days | **High** | Fatal | The design is big. See the cut list in [build-plan.md](../10-delivery/build-plan.md). |
| Keys exposed | **Already happened, partly** | Medium | The Gemini key, database password and MCP link appeared in the AI session history while being copied, and `.env.local` will sync to OneDrive. **Rotate them before going live.** |
| Resumes sent to the free Gemini tier | Medium | Medium | Free-tier prompts may be used by Google. Use made-up resumes only until on paid credits. |
| Architecture form missed | Low | High | Gates the Gemini credits |
| Portal changes or goes down | Low | High | Parser tests on recorded responses, plus the circuit breaker |
