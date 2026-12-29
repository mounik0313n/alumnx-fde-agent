# Alumnx Assistant

A WhatsApp-style web assistant for Alumnx AI Labs, built for the Alumnx AI FDE Talent Hunt.

1. **Knowledge Base chat.** Answers questions about programs, fees, dates and careers only from the Alumnx Knowledge Base. Every answer cites its sources, and every number, date, fee and email is checked against those sources before it is kept. Tokens and cost are shown per stage, per answer and per conversation.
2. **Resume to jobs.** Attach a PDF or Word resume in the chat (scanned PDFs too). The agent builds a skills profile with contact details removed, searches the live Alumnx Jobs MCP server and ranks the results with our own scoring. You can also just ask "find React jobs".
3. **Dashboard.** Question types, human feedback (Happy, Neutral, Not happy) and AI-evaluated sentiment in separate panels with their agreement rate, cost by day, stage and model, time to first word, grounding failures, and a drill-down into every conversation.

**Live:** https://alumnx-fde-agent.vercel.app · **Test login:** given in the submission form.

## How one message flows

```
browser ── POST /api/chat (streamed) ──► guard: login, rate limit, daily cost budget, file checks
   │
   ├─► planning agent (Gemini, JSON schema) ── decides for EVERY message:
   │      question type · sentiment · standalone rewrite of follow-ups · job keywords · up to 3 tools
   │
   ├─► composer starts at the same moment with the whole KB; its output is held until the plan arrives
   │      plan needs only the KB, or is small talk / off-topic ─► release it (fast first word)
   │      plan needs other tools ─────────────────────────────► cancel it, run the tools, compose again
   │
   ├─► tools the agent can call
   │      search_kb       the Alumnx Knowledge Base
   │      analyse_resume  PDF/DOCX → text (Gemini reads scanned PDFs) → contact details removed → profile
   │      get_profile     the user's saved profile (only if they agreed to save it)
   │      find_jobs       live Alumnx MCP: keyword search ("react developer") and/or resume search
   │                      → dedupe → rule scores → Gemini re-rank → top 6 cards with portal links
   │      recall_jobs     the jobs already shown in this chat, for follow-ups
   │
   ├─► grounding check: every number, date, fee and email must appear in the cited KB text
   │      fail → one stricter retry → still failing → safe refusal ("please check with support@alumnx.com")
   │
   └─► save reply + sentiment + an outbox event in one transaction; after the reply: rolling summary
```

No route is decided by a regex or a canned reply: the planner decides, the composer writes. Code only enforces safety (login, limits, file checks, the `post_job` block, the number check). See [ADR-016](docs/03-architecture/decisions/ADR-016-agent-routes-everything.md).

## Measured results

| What | Result |
|---|---|
| KB eval, 24 answerable questions | 23/24 facts right on the current agent (whole KB); the one miss is correct but worded differently from the test's exact phrase. Zero grounding retries. Hybrid search scored 18/24 on the same set, so the whole KB ships (ADR-014). |
| KB eval, 6 questions not in the KB | 6/6 correctly declined |
| Guide's MCP checks (3 keyword searches, 1 text resume, 1 scanned resume) | 5/5 returned relevant jobs; all 30 jobs carry their alumnx.com link |
| Agent routing (13 test messages incl. greeting, off-topic, prompt injection, complaint, follow-ups) | 13/13 routed correctly |
| Time to first word, live | KB questions 0.9 to 2.6 s. Job searches 8 to 9 s (portal search + re-rank before the intro). |
| Cost | about $0.002 per KB answer, about $0.003 per job search |
| Unit tests | 38 passing (number check, resume parsing, MCP parser, ranking) |

Run them yourself: `npm run eval:kb`, `npm run eval:jobs`, `npm run check:agent`, `npm test`.

## Job ranking

The portal's own order ignores experience: for a fresher frontend resume it put a 5 to 8 year lead role first. Our score:

`0.4 × Gemini fit + 0.3 × skill overlap + 0.2 × experience fit + 0.1 × location`

- Experience fit is 1 inside the job's range and drops 0.25 per year outside it. Unknown (keyword search, no resume) counts as neutral.
- Gemini writes every "why this fits" line and the missing skills. If the re-rank model fails, rule scores alone are used and the reply says so.
- If the portal is down, the user is told and chat keeps working.

## Stack and why

| Choice | Why |
|---|---|
| Next.js 16, TypeScript, Vercel (Singapore, next to the database) | One deployable, streaming responses, `after()` for background work |
| Gemini 3.1 Flash Lite: planner, composer, resume reading | Fastest and most available model in testing. 3.5 Flash Lite is the stand-in. |
| Gemini 3.8 Flash: job re-rank | Better judgement where it matters. If it hasn't answered in 3 s, the chat model races it. |
| Neon Postgres + pgvector, plain SQL | One database for chats, usage, feedback, sentiment, events and the KB index |
| Official MCP TypeScript SDK | Only `search_jobs_by_resume` and `search_jobs_by_keyword` are allowed. Any other tool, `post_job` above all, throws. |
| Outbox events + `after()` + sweep | Background work never slows or breaks chat, and nothing is lost. Designed to move to its own worker with QStash (ADR-011). |

Full design: [docs/](docs/README.md). Decisions: [docs/03-architecture/decisions](docs/03-architecture/decisions/README.md), especially ADR-012 (number check), ADR-014 (the eval chose retrieval), ADR-015 (what changed while building) and ADR-016 (the agent routes everything).

## Security
- Keys and the MCP link live only in environment variables (encrypted on Vercel). Nothing secret is in the code or Git.
- Login uses a signed, HttpOnly session cookie. Login attempts are limited.
- 8 messages a minute per user, and a daily cost budget per user.
- Uploads: PDF or DOCX only, checked by magic bytes, 5 MB maximum. Resumes are parsed in memory and never stored. Only the skills profile is saved, and only if the user ticks the box.
- KB text, resumes and job descriptions reach models as data blocks, never as instructions. Prompt injection was tested: the agent declines.
- Users can only read and rate their own conversations. The dashboard is admin-only.

## Run locally

```bash
npm install
cp .env.example .env.local      # fill in the values
npm run db:migrate              # creates the schemas and tables
npm run kb:ingest               # chunks and embeds the KB (needed only for KB_MODE=hybrid)
npm run dev
```

## Known limits (honest)

| Limit | Status |
|---|---|
| **Gemini free tier: 15 requests a minute per model**, shared by all users | **Open, and the biggest risk.** A KB message makes 2 calls, a job search 3 to 4, so the live app serves roughly 6 to 7 messages a minute in total. Past that, users see "very busy, try again in a minute". Fix: enable billing on the Gemini key (Tier 1, about $0.002 a message). Retries already jump to the stand-in model, which has its own quota. |
| Scanned, image-only PDFs | **Fixed.** When a PDF has no text layer, Gemini reads the page images (`resume_ocr` stage, cost logged). A clear message appears only if that also fails. |
| Jobs found only by keyword search show "Company not listed" | **Open: a portal limit.** The keyword tool doesn't return a company name. Resume searches usually do. |
| Ranking weights are reasoned, not tuned on labelled data | **Open: a deliberate trade-off.** There is no labelled set of good matches. The weights are tested on fictional resumes (`npm run eval:jobs`), and Gemini writes the reasoning. |
| Gemini capacity varies by day | **Mitigated.** Same-model retry for brief errors, a stand-in model for quota errors, a 7 s first-token timeout, and a hedged re-rank. Not every failure can be covered. |
| Background work runs in the same service (phase 1) | **Open: designed, not deployed.** The outbox, handlers and sweep are in place. Moving them to a separate worker with QStash is configuration, not new code (ADR-011). |
| Free-tier Gemini may use prompts to improve Google's products | **Open: privacy.** Resumes are stripped of contact details before any model call. Billing (paid tier) stops this use. |
