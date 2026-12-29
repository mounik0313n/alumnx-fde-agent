# Alumnx Assistant

A WhatsApp-style web assistant for Alumnx AI Labs, built for the Alumnx AI FDE Talent Hunt.

1. **Knowledge Base chat.** Answers questions about programs, fees, dates and careers only from the Alumnx Knowledge Base. Every answer cites its sources, and every number, date and fee is checked against those sources before you see it. Tokens and cost are shown per stage, per answer and per conversation.
2. **Resume to jobs.** Upload a PDF or Word resume in the chat. It builds a skills profile (contact details removed), searches the Alumnx Jobs MCP server, and ranks the results with our own scoring.
3. **Dashboard.** Question types, human feedback (Happy, Neutral, Not happy) and AI-evaluated sentiment in separate panels with their agreement rate, cost by day, stage and model, time to first word, grounding failures, and a drill-down into every conversation.

**Live:** _added after deploy_ · **Test login:** given in the submission form.

## How one message flows

```
browser ── POST /api/chat (streamed) ──► request guard: login, rate limit, daily cost budget, file checks
   │
   ├─ greeting ─────────────────────────► fixed reply (no model call)
   ├─ plain question (fast path) ───────► composer with the whole KB in the prompt
   └─ resume, jobs, skills, follow-up ──► planner (JSON plan, up to 3 tools)
                                             ├─ analyse_resume: PDF/DOCX → text → contact details removed → profile
                                             ├─ get_profile: saved profile (only with consent)
                                             └─ find_jobs: 4 MCP searches → dedupe → rule scores → Gemini re-rank → top 6
                                          ► composer (streams, cites [chunk ids])
   ► grounding check: every number, date, fee and email must appear in the cited KB text
       fail → one stricter retry → still failing → safe refusal ("please check with support@alumnx.com")
   ► save the reply and an event in one transaction (outbox)
   ► after the reply: AI sentiment + question type, rolling summary every 6 messages, sweep for missed events
```

## Measured results

| What | Result |
|---|---|
| KB eval, 24 answerable questions | 23/24 facts right (whole KB). Hybrid search scored 18/24 on the same set, so the whole KB ships (ADR-014). |
| KB eval, 6 questions not in the KB | 5/6 correctly declined. The sixth timed out instead of answering, so nothing wrong was said. |
| Time to first word | Eval of 30 questions: median 1.0 s, p95 2.9 s. Production build, 8 questions: 1.3 to 4.3 s. Greetings 0.1 s. |
| Cost per KB answer | about $0.002 |
| Resume to jobs (fictional resumes) | about $0.003 and 12 to 14 s per resume |
| Unit tests | 38 passing (grounding and number check, resume parsing, MCP parser, ranking) |

Run them yourself: `npm run eval:kb`, `npm run eval:jobs`, `npm test`.

## Job ranking

The portal's own order ignores experience: for a fresher frontend resume it put a 5 to 8 year lead role first. Our score:

`0.4 × Gemini fit + 0.3 × skill overlap + 0.2 × experience fit + 0.1 × location`

- Experience fit is 1 inside the job's range and drops 0.25 per year outside it.
- Skills are normalised (js = javascript, ml = machine learning).
- Below 45 is labelled "stretch".
- If the re-rank model fails, rule scores alone are used and the reply says so.
- If the portal is down, the user is told, and chat keeps working.

## Stack and why

| Choice | Why |
|---|---|
| Next.js 16, TypeScript, Vercel (Singapore) | One deployable, streaming responses, `after()` for background work |
| Gemini 3.1 Flash Lite (planner, composer, sentiment, summary) | Cheapest model that was fast and available. 3.5 Flash Lite was overloaded on 30 Dec. |
| Gemini 3.8 Flash (job re-rank only) | Better judgement where it matters. Falls back to the chat model after 6 s. |
| Neon Postgres + pgvector, plain SQL | One database for chats, usage, feedback, sentiment, events and the KB index |
| Official MCP TypeScript SDK | Only `search_jobs_by_resume` and `search_jobs_by_keyword` are allowed. Any other tool, including `post_job`, throws. |
| Outbox events + `after()` + sweep | Background work never slows or breaks chat, and nothing is lost. It can move to a separate worker service with Upstash QStash (ADR-011). |

Full design: [docs/](docs/README.md). Decisions: [docs/03-architecture/decisions](docs/03-architecture/decisions/README.md), especially ADR-012 (number check), ADR-014 (eval decided retrieval) and ADR-015 (what changed while building).

## Security
- Keys and the MCP link live only in environment variables. Nothing secret is in the code or Git.
- Login uses a signed, HttpOnly session cookie. Login attempts are limited.
- 8 messages a minute per user, and a daily cost budget per user.
- Uploads: PDF or DOCX only, checked by magic bytes, 5 MB maximum. Resumes are parsed in memory and never stored. Only the skills profile is saved, and only if the user ticks the box.
- KB text, resumes and job descriptions are passed to models as data blocks, never as instructions.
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
- Scanned image-only PDFs can't be read (no OCR). The user gets a clear message.
- Jobs found only by keyword search have no company name, because the portal doesn't return one.
- The ranking weights are reasoned, not tuned on labelled data.
- Gemini capacity varies day to day. Retries and stand-in models cover most failures, but not all.
- Background work runs in the same service (phase 1). The separate worker service with QStash (phase 2) is designed but not deployed.
