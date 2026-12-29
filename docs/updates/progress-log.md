# Progress log

Every step, in order, with its result. Newest day first. Mistakes are recorded too.

---

## Tue 29 Dec 2026

### Understanding the brief
1. **Read the participant guide** (.docx) end to end, including its 5 reference images (chat, resume flow, dashboard, MCP portal screenshots).
2. **Downloaded the Knowledge Base** Google Doc as text: 30 KB, 6 sections. Saved to `knowledge-base/`.
3. **Downloaded the "About Alumnx" doc.** Compared it line by line with the KB.
   - Finding: they're nearly identical, but the **Talent Hunt dates and prize wording differ** (28 Dec, 8 PM and "by 6 Jan" vs 29 Dec, 11 AM and "7 Jan").
4. Wrote the first spec (now `docs/01-requirements/feature-checklist.md`).
5. Found that the guide's chat screenshot says the next cohort starts "Jan 19". **The KB says 18 Jan 2027.** Added it to the eval.

### First architecture (v1)
6. Drew a v1 architecture (router + 2 tools) as a private artifact page.
7. **Mistake:** I later wrote that the architecture form was "✅ submitted". **It was not.** Corrected on request.

### Accounts and secrets
8. Created `.env.example`, `.env.local` (git-ignored) and `.gitignore`. Generated `SESSION_SECRET` locally.
9. Made **2 made-up test resumes** (Riya Sample, AI engineer, 3 years; Karan Placeholder, frontend, 1.5 years), each as PDF and DOCX, marked fictional.
10. Opened Alumnx Jobs, AI Studio, Neon and the architecture form in the browser pane. Declined optional cookies on Alumnx.
11. **Gemini:** reused your existing key from AI Studio project "test" (no new key created). Saved it to `.env.local`.
12. **Neon:** created project **`alumnx-assistant`** in Singapore, leaving your 3 other projects untouched. Saved the pooled and direct URLs.
13. **Alumnx login:** a Google consent popup and a profile form appeared. **You** clicked Allow and filled in the profile (your personal data), as you should.
14. **MCP link** copied from "Connect through MCP" into `.env.local`.
15. ⚠️ The Gemini key, database password and MCP link were **shown in the AI session's history** while being copied. They need rotating before going live.

### Verification (all run, not assumed)
16. **Gemini:** listed the available models. `gemini-3.8-flash` and `gemini-3.5-flash-lite` replied "ok".
    - **3.8 Flash used 80 thinking tokens** for a one-word reply.
    - `gemini-embedding-2` returned 768 dimensions.
17. **Neon:** connected (Postgres 18.7); **pgvector 0.8.7 enabled**.
18. **MCP:** connected with the official SDK and listed **6 tools** (2 expected).
    - Ran keyword searches ("AI Engineer", "react") and resume searches for both made-up resumes: real jobs back in 57–164 ms.
    - **`post_job` was blocked by our guard** before any network call.
    - Findings: results are **Markdown text**; **the portal's ranking ignores experience level** (a freshers' role ranked first for 3 years of experience).

### Production architecture (v2)
19. Rewrote the architecture as production-grade: planner and composer agents, grounding check, hybrid retrieval, blended job ranking, Redis, reliability, security, evals. Redrew the 3 diagrams and updated the artifact.

### Requirements and pricing (this pack)
20. **Checked prices and free-tier limits** on the official pages.
    - Gemini 3.8 Flash **doubles on 1 Jan 2027** ($1.50 / $7.50 per million tokens).
    - **Free-tier prompts may be used to improve Google's products.**
    - Upstash free: 500K commands a month. Neon free: scales to zero after 5 min. Vercel Hobby: 4.5 MB bodies, daily cron.
21. **Tested the cheap models: `gemini-2.5-flash` and `gemini-2.5-flash-lite` are "no longer available to new users".**
    - Changed the plan to 3.1 Flash-Lite, 3.5 Flash-Lite and 3.8 Flash, and fixed the fallback chains.
    - The `gemini-3.5-flash` alias silently answers as 3.6, so model ids are now pinned.
22. Wrote this documentation pack: requirements (40 with IDs), as-is, to-be, gap analysis, honest review, architecture, 8 decision records, threat model, secrets and rotation, caching and Redis, cost model, data model, test and eval plan, runbook, observability, build plan, submission checklist, video outline.
23. Found that **the Desktop is synced to OneDrive** and **`the home folder` is itself a Git repo**. Both are noted, with fixes.
24. Moved everything into the structured project folder on the Desktop.

### Decoupled architecture (your request)
25. You shared a reference data-pipeline diagram (Kafka, S3, Snowflake, dbt, Airflow, Docker, Power BI) and asked for a decoupled design.
26. Mapped each piece to a $0 serverless equivalent. Chose **2 deployed services (web + worker) joined by Upstash QStash events**, with **raw → core → mart** data layers in Neon. Rejected full microservices (2–3 days of infrastructure and $20–100+ a month). Checked QStash free limits on the official page: 1,000 messages a day, 10 schedules, dead letters kept 3 days.
27. Wrote [decoupled-architecture.md](../03-architecture/decoupled-architecture.md) and ADR-009. Updated the data model, runbook, secrets, cost, build plan and env files. Redrew the deployment figure and updated the artifact.

### Architecture review and five fixes (your request)
28. Rated the architecture honestly: strong design, too big for the time. Main risks: a lagging dashboard judges would notice, a citation-only grounding check, unmeasured speed, and uncalibrated ranking weights.
29. Applied five fixes as ADR-010 to ADR-014: live dashboard, staged worker (inside web first), number check in grounding, parallel search plus speed measurement, day-1 eval to choose the retrieval method. Updated the architecture, data, cache, test, ops and plan docs, the flowcharts and the interactive diagram.

### Architecture form submitted (30 Dec)
30. Rewrote the three form answers in plain first person style, pasted them, you uploaded the 5 images, and the form was submitted on 30 Dec. Google showed "Approach received". An API key may follow by email or WhatsApp if eligible.

### Build (30 Dec)
31. Built the whole app as one Next.js 16 app: login, WhatsApp-style chat, KB answers with the number check, resume to jobs over the live Alumnx MCP, feedback, live dashboard. 38 unit tests.
32. Day-1 eval chose the whole KB in the prompt over hybrid search (21/24 vs 18/24 facts, both 6/6 refusals). Composer moved to Gemini 3.1 Flash Lite because 3.5 was overloaded. ADR-014, ADR-015.
33. Pushed to GitHub as mounik0313n (public): https://github.com/mounik0313n/alumnx-fde-agent. Deployed on Vercel under mounik0313n, Singapore: https://alumnx-fde-agent.vercel.app
34. Live audit as candidate, judge and admin. Found and fixed: "find React jobs" used an old saved resume instead of searching for React; job follow-ups re-ran the search; the job intro pointed to the dashboard; stray spaces; a hung resume call waited 20 s.
35. Removed every rule-based route: the planner now decides every message, and the composer starts at the same time so the first word stays fast. Added keyword job search, `recall_jobs`, reading scanned PDFs, sentiment from the planner call, and a complaint question type. ADR-016.
36. Found the biggest live risk: the Gemini key is free tier (15 requests a minute per model, shared by all users). Cut calls per message, made quota errors jump straight to the stand-in model, and added an honest "busy" message. The real fix is enabling billing.

### Agent guide review and hardening (31 Dec)
- Checked the build against the agent build guide. Added: input sanitiser, run limits, PII and secret redaction,
  instruction-leak block, scrypt password hash, Postgres login throttle with hashed IPs, same-origin checks,
  security headers, SHA-256-keyed caches, delete a chat / delete my data, job kill switch (ADR-017).
- UI: live agent steps, "How I answered" trace, follow-up suggestions, AI-generated label, Report, copy, stop,
  drag-and-drop and paste upload, chat search and delete, dark mode, score gauges on job cards.
- Dashboard: agent routes, guardrails fired, reported answers.
- Evals: routing and safety suites through the real API; CI workflow. README rewritten with diagrams.

### Not done yet (honest)
- Enable billing on the Gemini key (or use the Alumnx-provided key, if it arrives) before judges test.
- Rotate the Gemini key, database password and session secret (planned 2 Jan), then update them on Vercel.
- Record the 2 to 3 minute video and submit the deliverables form by 3 Jan, 23:59 IST.
- Phase 2 worker service (QStash) is designed, not deployed.
