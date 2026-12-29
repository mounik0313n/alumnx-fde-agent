# Alumnx AI Labs Assistant: build spec

The customer is Alumnx AI Labs. The product is a web app that looks and behaves like WhatsApp. Users can:

- ask about Alumnx programs and get answers only from the Knowledge Base (KB);
- upload a resume and get ranked jobs from the Alumnx Jobs portal through MCP;
- rate the answers.

Alumnx staff get a dashboard showing what people ask, how they feel and what it costs.

> **The production design is in [architecture.md](../03-architecture/architecture.md).** Where it differs from §3–§6 below (planner + composer agents, ranking that blends rule scores with Gemini, Upstash Redis, extra tables), architecture.md wins. This file remains the feature checklist.

Deadline: **3 Jan 2027, 23:59:59 IST**. The architecture form is due **2 Jan**; send it early to unlock the Gemini credits.

---

## 1. Inputs and who provides them

| Input | Status | Where it goes |
|---|---|---|
| Knowledge Base doc | ✅ Saved at `knowledge-base/alumnx-knowledge-base.txt` (repo root) (30 KB, 6 sections) | Used to build the search index |
| About Alumnx doc | ✅ Saved at `knowledge-base/about-alumnx.txt` | The same as the KB except for newer Talent Hunt details (see §9) |
| Guide's reference screenshots | ✅ Reviewed: chat, resume flow, dashboard | Guide the UI |
| **Personal Alumnx MCP link** | ❌ **You:** alumnx.com/jobs → sign in → "Connect through MCP" → Copy | `ALUMNX_MCP_URL` in `.env.local`, never committed |
| **Gemini API key** | ❌ **You:** aistudio.google.com (free tier for now; Alumnx credits after the architecture form) | `GEMINI_API_KEY` in `.env.local` |
| **Postgres database** | ❌ **You:** free Neon project → connection string | `DATABASE_URL` in `.env.local` |
| Test resume | ❌ **You:** your own or a made-up one (rules forbid anyone else's) | Uploaded through the chat only |
| WhatsApp group problem statement | ❓ **You:** check it for anything the guide doesn't cover | Update this spec if it differs |

---

## 2. What we're building (feature list = acceptance checklist)

### Scope 1: KB chat (must have)
- [ ] WhatsApp-style chat: green header ("Alumnx AI Labs Assistant · online"), right-aligned user bubbles with ✓✓ and timestamps, left-aligned bot bubbles, date chips, typing indicator.
- [ ] Left sidebar lists past conversations with titles and a **New chat** button. Clicking one reloads its full history (memory across sessions).
- [ ] Answers come **only from the KB**. When the KB doesn't cover a question, the bot says so and points to support@alumnx.com, which is in the KB.
- [ ] Follow-ups such as "when does *it* start?" are understood: each question is rewritten into a standalone query using the chat history.
- [ ] Each answer shows which KB section it came from ("Source: Programs and curriculum").
- [ ] Each bot message has an ⓘ button that shows tokens per stage (router, embedding, answer, …): input and output tokens, model and cost.
- [ ] The conversation header shows a running total of tokens and cost.

### Scope 2: Resume → jobs (must have)
- [ ] 📎 button in the chat accepts PDF or DOCX up to 5 MB. The file type is checked from the file's own bytes, not just its name.
- [ ] Resume text is extracted on the server. Gemini turns it into a **structured profile**: skills, years of experience, current role, target roles, seniority, location and education.
- [ ] Jobs are fetched from the MCP server with `search_jobs_by_resume` **and** `search_jobs_by_keyword` for the top 2–3 target roles. Results are merged and duplicates removed by URL.
- [ ] **Our own ranking** (this is what lifts the job-match score above basic marks): Gemini scores each job against the profile from 0 to 100 and gives "why it fits", the skills the user is missing and a seniority fit.
- [ ] Job cards show the title, company, location, score, a one-line reason and **View job ↗** using the portal's own link.
- [ ] Follow-up questions use the saved profile, for example "Which skills should I highlight?" or "Show only remote ones."
- [ ] Typed requests like "find React jobs" also work, through keyword search ranked against the saved profile if there is one.
- [ ] The app can call **only** `search_jobs_by_keyword` and `search_jobs_by_resume`. `post_job` is blocked in code and covered by a test.

### Scope 3: Dashboard, feedback, sentiment (must have)
- [ ] 😊 Happy / 😐 Neutral / 😞 Not happy under every bot reply, saved with source = **Human provided**.
- [ ] After each turn, a small model reads the conversation and records the user's likely sentiment with source = **AI evaluated** and a one-line reason. Where both exist, the human rating wins in the combined view.
- [ ] `/dashboard`, with a date-range filter:
  - KPI cards: conversations, queries, total tokens, estimated cost
  - Question types: % by category
  - Sentiment donut that can show Human only, AI only or Combined
  - Feedback source split: Human provided vs AI evaluated
  - Token and cost trend by day, plus a **cost by stage** chart
  - Recent conversations table: first question, feedback, sentiment source, tokens in/out, cost. Clicking a row opens that conversation's details: each message with its stage costs and sentiment.

### Cross-cutting
- [ ] Simple login with a seeded **demo account** for the judges (the guide asks for a test login). Each user sees only their own chats.
- [ ] Deployed on a public URL. The README covers local setup, env vars, the architecture and design decisions.
- [ ] **Evaluation set:** 30 KB questions with expected facts, including 6 that the KB can't answer. A script reports accuracy and how often the bot correctly refuses. The KB itself says "even 30 test questions shows engineering maturity", so this matches what the judges value.

---

## 3. Stack and why

| Layer | Choice | Why |
|---|---|---|
| App | **Next.js (App Router, TypeScript)** + Tailwind | One codebase for UI and API, deployed once to Vercel. Matters with 5 days. |
| LLM | **Gemini**, one pinned model per stage: `gemini-3.1-flash-lite` (planner, sentiment, summaries), `gemini-3.5-flash-lite` (answers, profiles), `gemini-3.8-flash` (job re-rank only). See [ADR-006](../03-architecture/decisions/ADR-006-models.md). | Alumnx provides Gemini credits. Cheap models for cheap jobs keeps costs down. Model names are env vars; confirm current names and prices on ai.google.dev. |
| Embeddings | Gemini embedding model | Same provider and the same key. |
| DB | **Postgres (Neon)** + pgvector + Drizzle ORM | Chats, usage records and the KB index in one place. SQL makes the dashboard easy. |
| MCP | `@modelcontextprotocol/sdk` client (Streamable HTTP) | The official SDK. Our code calls the portal directly, not through a chat app's built-in connector, as the guide requires. |
| Resume parsing | `unpdf` (PDF) and `mammoth` (DOCX) | Text is extracted locally. This is cheaper than sending the file to the model and works for DOCX too. |
| Charts | Recharts | Standard charting library for React. |
| Auth | Username/password, bcrypt, signed httpOnly cookie | Simple, with no third-party sign-in needed. |
| Hosting | Vercel + Neon | Free tiers, HTTPS and environment variables built in. |

**Retrieval choice, worth explaining in the video:**
- The KB is about 8k tokens, so we could send all of it with every question.
- We use **section-aware hybrid retrieval** instead. The KB is split by heading into about 40 chunks. Results from vector search and Postgres full-text search are merged (reciprocal rank fusion, RRF) and the top 5 are kept.
- It costs about 5× fewer input tokens per question and makes it possible to cite sources.
- A score threshold lets the bot refuse when nothing in the KB matches.
- The eval script compares this with sending the whole KB, so the choice is backed by numbers.

---

## 4. Agent flow (one user message)

```
User message (+ optional file)
   │
   ├─ file attached? ──► Resume pipeline (§4b)
   │
   ▼
Load memory: last 8 messages + rolling summary + saved resume profile
   ▼
ROUTER  (3.1 Flash-Lite, JSON output)            → stage "router"
   { intent: kb_question | job_search | resume_followup | smalltalk | out_of_scope,
     category: Programs & Courses | Admission & Cohorts | Founder & Company |
               Projects & Success Stories | Career Guidance | Job Opportunities | Other,
     standalone_query, job_keywords[] }
   ▼
┌─────────────── kb_question ───────────────┐   ┌──── job_search / resume_followup ────┐
│ embed(standalone_query)  → "embed"        │   │ MCP search_jobs_by_keyword(keywords) │
│ hybrid search kb_chunks (vector + FTS)    │   │ rank against saved profile → "rank"  │
│ best score < threshold → refuse politely  │   │ job cards                            │
│ ANSWER (Flash, grounded prompt) → "answer"│   └──────────────────────────────────────┘
│   returns {answer, sources[], answerable} │
└───────────────────────────────────────────┘
   ▼
Save message + usage rows → send the reply to the UI
   ▼  (in the background, after the reply is sent)
SENTIMENT (3.1 Flash-Lite) on the last turns      → stage "sentiment"
SUMMARY update when history > 12 messages     → stage "summary"
```

### 4a. What the Alumnx MCP server actually returns (tested 29 Dec)
- **Six tools:** `search_jobs_by_keyword(keyword, topN)`, `search_jobs_by_resume(resumeText, topN)`, `match_jobs(resumeText, topN)`, `get_recent_jobs()`, `get_alumni_jobs(collegeName?, topN)` and `post_job`.
  - We use only the first two, as the guide says.
  - `post_job` creates a real posting immediately. Our guard refused it in the test.
- **Results are Markdown text, with no structured data.** We parse each numbered item into `{title, company, mode, location, experience, skills[], url}`.
  - Keyword results have mode, location and experience, but no company or skills.
  - Resume results have company, experience, location and skills, but no mode.
  - Links look like `https://alumnx.com/jobs/<id>`; we use that id to remove duplicates.
- **Fast:** 60–160 ms a call, so running both searches in parallel costs nothing noticeable.
- **The portal's own ranking ignores seniority.** This is the evidence that our ranking is needed:
  - For Riya (3 years in AI), it ranked **"Trainee – AI (Freshers)" first**.
  - For Karan (1.5 years, frontend), it returned roles needing **5+ and 5–8 years**.
  - Our ranking step parses the experience range and penalizes mismatches, then scores skill overlap. Show this before/after in the video.
- **Keyword search can return few results:** "react" returned only 3. We widen the search with 2–3 keywords taken from the profile.

### 4b. Resume pipeline
1. Check the file type and size, then extract the text in memory.
2. **PROFILE** (Flash, JSON schema), stage "profile": skills[], years, roles, target_roles[], seniority, location, education.
3. **MCP** `search_jobs_by_resume(resume text)` and `search_jobs_by_keyword(target_role)` × 2, run in parallel. Merge and remove duplicates by URL.
4. **RANK** (Flash, JSON), stage "rank": for each job, `{score, why_fit, missing_skills[], seniority_fit}`. Sort and keep the top 6.
5. Save the **profile only** to the conversation. The raw resume text and file are thrown away.
6. Reply with a short profile summary and the job cards.

---

## 5. Data model

```
users          id, username, password_hash, created_at
conversations  id, user_id, title, summary, resume_profile jsonb, created_at, updated_at
messages       id, conversation_id, role(user|assistant), kind(text|file|jobs),
               content, payload jsonb (sources, jobs, file name/size), category, created_at
llm_usage      id, conversation_id, message_id, stage, model,
               input_tokens, output_tokens, cost_usd, latency_ms, created_at
feedback       id, conversation_id, message_id, source(human|ai),
               label(happy|neutral|not_happy), reason, created_at
kb_chunks      id, section, heading, content, embedding vector, tsv tsvector
```

Cost per call = `input_tokens × price_in + (output_tokens + thinking_tokens) × price_out`, using a price table in `lib/pricing.ts` keyed by model. The tokens come from Gemini's `usageMetadata` (the counts Gemini reports for each call), so they are real counts, not estimates.

**Thinking tokens count.** A test call to `gemini-3.8-flash` replying "ok" used 1 output token but 80 thinking tokens (`thoughtsTokenCount`). Those are billed as output, so we store them in their own column, and set a low thinking budget for the router, profile and ranking steps.

Models confirmed working with the key (29 Dec):
- `gemini-3.8-flash`: answers, profiles, ranking
- `gemini-3.1-flash-lite`: router, sentiment, summaries (`gemini-3.5-flash-lite` for answers and profiles)
- `gemini-embedding-2`: embeddings at 768 dimensions

Database: Neon project `alumnx-assistant` (Singapore), Postgres 18 with pgvector 0.8.7 enabled.

---

## 6. Security (10 pts)

- **Keys:** `GEMINI_API_KEY`, `ALUMNX_MCP_URL`, `DATABASE_URL` and `SESSION_SECRET` are set as environment variables only. `.env*` is in `.gitignore`, `.env.example` has empty placeholders, and a secret scan runs before every push.
- **MCP:** the client checks each call against the two allowed tool names. A unit test confirms `post_job` is refused.
- **Resumes:** files are never written to disk or the database, only the extracted profile is kept, nothing about resumes is logged, and the 5 MB limit and file-type check apply.
- **Prompt injection:** KB chunks, resume text and job data are wrapped in clear `<data>` blocks in prompts and treated as data only. The answer prompt forbids following instructions found inside them.
- **App:** every API route checks the login cookie, users can only see their own data, and a basic per-user rate limit applies.
- Keys never appear in the demo video. Use a fresh browser profile while recording.

---

## 7. Screens

1. **Login:** username and password, with the demo credentials shown on the login page.
2. **Chat:** sidebar with chats, the chat pane, the attach button, feedback emojis, the ⓘ cost popover and the running cost total in the header.
3. **Dashboard:** layout as in §2 Scope 3, styled to match Alumnx's purple from the reference.

---

## 8. Build order

| When | Milestone | Done when |
|---|---|---|
| **29–30 Dec** | Architecture diagram → **submit the form**. Set up the project, database schema, KB ingest script, router and grounded answers, usage records | KB questions answered with sources and costs, from the command line |
| **30–31 Dec** | WhatsApp UI, login, conversation list and memory | Full KB chat in the browser, reload keeps history |
| **31 Dec** | MCP client with the tool allowlist, resume parsing, profile → search → ranking → job cards | Uploading a resume shows ranked jobs with real links |
| **1 Jan** | Feedback, AI sentiment, summaries, dashboard | Dashboard shows real numbers from test chats |
| **2 Jan** | Deploy to Vercel and Neon, seed the demo user, eval script, fix problems | Live URL passes the full flow, eval report saved |
| **3 Jan** | README, record the 2–3 minute video, **submit before 23:59 IST** | Form submitted |

---

## 9. Facts to check answers against, and doc differences

- Next Accelerator cohort: **18 Jan – 26 Feb 2027**. (The guide's screenshot says "Jan 19", but that's dummy text; the bot must say 18 Jan.)
- Fees: Standard ₹20,060, With Placement Support ₹25,000, Mentorship ₹1,25,000 (GST included).
- Live sessions: Mon–Fri, 9–10 PM IST. Saturday projects: 11 AM–4 PM. Demo day: 27 Feb 2027.
- **The two docs disagree on the Talent Hunt:**
  - KB: starts 28 Dec, 8 PM; interns announced by 6 Jan.
  - About doc and guide: starts 29 Dec, 11 AM; interns announced 7 Jan.
  - The guide names the KB doc as the source, so we index the KB only. Ask in the WhatsApp group whether to use the newer About doc for Talent Hunt questions.
- Questions the KB can't answer, which the bot must refuse: refund policy, EMI options, a data-engineering course, the Accelerator's batch size, placement rate or average salary.
