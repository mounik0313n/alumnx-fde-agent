# Honest review

You asked for brutal honesty. Here it is.

## 1. The biggest risk is time, not technology

- About **45 hours of work in about 4.5 days**, solo, over New Year. The design is production-grade on paper, but **none of it exists yet**.
- The guide itself warns that a smaller product that works beats a bigger one that breaks.
- **What we do about it:**
  - strict P0/P1/P2 tiers ([build-plan.md](../10-delivery/build-plan.md))
  - something deployed every day
  - a written cut order
  - submission at 21:00 on 3 Jan, not 23:59
- If on Thursday night resume → jobs doesn't work on the live URL, **stop adding P1/P2 items** until it does.

## 2. Over-engineering traps (each one tempting, each one can sink the deadline)

| Trap | Verdict |
|---|---|
| The agent design: an open multi-step loop | ❌ Kept to a planner with at most 3 steps (ADR-002) |
| LangChain or LangGraph "because the course teaches it" | ❌ Adds abstraction we'd have to explain and debug. The Vercel AI SDK plus our own executor is enough. |
| A separate vector database (Pinecone and similar) | ❌ pgvector in the database we already have |
| A queue service (Inngest, QStash) | ❌ `after()` plus an idempotent sweep is enough at this scale |
| A paid observability tool | ❌ Our `llm_usage` and `tool_calls` tables cover it |
| Decoupling into web + worker with an event bus | ✅ Kept, at ~3 h extra. **Full microservices, Kafka, a warehouse or Airflow would be ❌**: they look impressive on a diagram, but cost money and days. Judges score a working product, not boxes. If behind schedule on Fri, the worker runs inline in web (one switch) and the events are still kept. |
| Redis | ✅ Keep it, because it's free and the right serverless pattern, but **P1**. If Upstash sign-up blocks you, the Postgres fallback ships first. |
| 40-case planner eval and Playwright | ⚠️ P2. The 30-question RAG eval is the one that matters for scoring. |

## 3. Security: what is already not perfect

- **The secrets have already been exposed twice:** they appeared in an AI assistant's session history, and they're in a OneDrive-synced folder. **That's not production-grade until they're rotated.** It's 30 minutes of work, scheduled for 2 Jan.
- **Your Gemini key lives in a project called "test"** that may be used by other apps. A dedicated project and key for this app is better practice and makes cost attribution clean.
- **Your home folder is a Git repo.** One wrong `git add -A` from `the home folder` could commit personal files. This project gets its own repo, and you should consider whether the home-folder repo is intentional.
- **Free-tier Gemini plus real resumes is a privacy problem** (free-tier content may be used to improve Google's products). Use made-up resumes only, which the rules require anyway, until on paid credits.
- **The demo login is public** by design. The dashboard it shows must contain only demo data.

## 4. Cost: the honest numbers

- The **app will cost under $5** for the whole hunt, and infrastructure is $0.
- That's only true because we **don't** use 3.8 Flash everywhere:
  - It now costs **$7.50 per million output tokens, thinking included**, from 1 Jan, and it thinks even for "ok".
  - Using it as the default would multiply the cost per answer by about 3.5 and make answers slower.
- **The 2.5 models I first planned as cheap fallbacks are no longer available to new users.** I found that by testing, not reading. This is why every assumption gets tested.

## 5. Quality: where points will actually be won or lost

1. **Job match (part of the 25):** the portal's own ranking is visibly weak on experience level. Our blended ranking plus a before/after shown in the video is the single most valuable thing we build.
2. **KB accuracy (the rest of the 25):**
   - Tables hold the fees and dates. If table rows aren't rewritten as sentences during ingestion, retrieval will miss them. This is the most likely cause of wrong answers.
   - The dummy "Jan 19" in the guide's screenshot is a trap. The KB says 18 Jan.
3. **"Working product" (30) is judged on the live link.** Neon sleeping after 5 minutes means the first request can be slow. Warm it up before judging.
4. **The video (15)** must open with Alumnx's problem. Most participants will open with their tech stack.

## 6. Things I (the assistant) got wrong today, for the record

- I said the architecture form was submitted. It wasn't.
- My first plan assumed `gemini-2.5-*` models as cheap fallbacks; they're unavailable.
- My first cost estimate wasn't backed by real prices. It's now replaced with sourced figures.
- I reused your existing Gemini key instead of recommending a dedicated one up front.

## 7. Architecture review (29 Dec, evening) and what changed

Rated **8/10 as a design, 5/10 as a 4.5-day solo plan.** Estimated 80–85/100 if everything ships, 55–65 if extra parts break on the live link. Five fixes were applied:

| Problem found | Fix | Record |
|---|---|---|
| Dashboard 1–2 min behind: a judge wouldn't see their own chat | Dashboard reads `core` live; `mart` deferred | ADR-010 |
| Two services + queue before the core works = more ways to fail | Worker code from day 1, runs inside web; own service only in phase 2 if P0 is live | ADR-011 |
| Grounding check only checked citations, not facts | Every number, date and amount must appear in the cited sources | ADR-012 |
| "< 3 s to first word" never measured; two model calls in a row | Search runs in parallel with the planner; greetings skip it; Neon warmed; timing logged from day 1 | ADR-013 |
| Search vs whole KB argued on weak cost grounds | Day-1 eval decides; ship the whole KB if it is as accurate | ADR-014 |

**Still open (not fixed by design):** ranking weights 40/30/20/10 are uncalibrated; the portal's candidate pool can be small; scanned (image-only) PDFs can't be read (no OCR, the user gets a clear message); the portal's Markdown format can change; free QStash quota only matters if phase 2 ships.

## 8. Bottom line

The design is solid and will impress if it's built. **The plan only works if P0 ships first and nothing gets rebuilt.** Next action: set up the code and get KB chat deployed by tomorrow night, and submit the architecture form tomorrow.
