# Requirements

**Source:** *Alumnx AI FDE Talent Hunt Participant Guide* (.docx), read end to end on 29 Dec 2026, plus the Alumnx Knowledge Base and the "About Alumnx" doc.

Every requirement has an ID, so the build plan, tests and the submission checklist can point back to it.

- **Priority:** P0 means the guide requires it; missing it costs points directly. P1 is strongly implied by how the work is scored. P2 is our own addition.
- **Status** is updated in [../updates/progress-log.md](../updates/progress-log.md).

## 1. Context

| Item | Value |
|---|---|
| Customer | Alumnx AI Labs, Hyderabad. Treat them as an FDE client. |
| Product | A **web** app that looks like WhatsApp. The real WhatsApp API is not needed. |
| Team | Solo |
| Tech | Free choice. **The choices and how well they're explained are scored.** |
| Guiding rule | "A smaller product that works well beats a bigger one that breaks." |
| Hunt opens | 29 Dec 2026, 11:00 IST |
| Architecture form | By **2 Jan 2027**. If accepted, Alumnx sends Gemini API credits. |
| Final deadline | **3 Jan 2027, 23:59:59 IST** |
| Results | 7 Jan. The top 2 get a paid 2-month internship, ranks 3–5 get a referral, the top 10 get an interview call. |

## 2. Deliverables

| ID | Requirement | Priority | Acceptance |
|---|---|---|---|
| DEL-01 | **Agent architecture**: a flowchart of the process flow that shows the agent and its tools. It's a plan, not the finished product. | P0 | Submitted on the architecture form by 2 Jan |
| DEL-02 | **Deployed app URL**, plus a **test login** if the app needs one | P0 | A judge can open it, sign in and finish every flow |
| DEL-03 | **GitHub repo** whose **README explains how to run the project** | P0 | A clean clone, following the README, runs locally |
| DEL-04 | **Explanation video, 2 to 3 minutes** | P0 | Viewable by anyone with the link (the KB adds this rule); no keys visible |
| DEL-05 | Repo is **public**, or private with Alumnx added as a collaborator (stated in the KB) | P0 | Checked before submitting |

## 3. Scope 1: chat that answers from the Knowledge Base

| ID | Requirement | Priority | Acceptance |
|---|---|---|---|
| KB-01 | Answer questions **using the KB as the main source**: the company and founder, courses and programs, cohorts, success stories, other company information | P0 | ≥ 90% fact accuracy on the 24 answerable eval questions |
| KB-02 | **If the answer isn't in the KB, say so. Don't make one up.** | P0 | All 6 unanswerable eval questions get a refusal |
| KB-03 | **Continuous conversation**: context carries across messages | P0 | "When does *it* start?" after asking about the Accelerator → 18 Jan 2027 |
| KB-04 | **History and memory across sessions**; users can **return to previous conversations** | P0 | Log out, log in, open an old chat: full history shows and follow-ups still work |
| KB-05 | Track tokens **per conversation**: input, output, **usage per stage**, **estimated cost** | P0 | Each model call logged with its stage |
| KB-06 | Show token and cost breakdowns **per question and per conversation** | P0 | ⓘ on each reply shows its stages; the chat header shows conversation totals |
| KB-07 | Use only facts from the KB. The screenshots are dummy data (they say "Jan 19"; the KB says 18 Jan). | P0 | The eval includes the cohort date |
| KB-08 | Show the KB section each answer came from | P2 | Every factual answer shows a source |

## 4. Scope 2: resume analysis and job recommendations

| ID | Requirement | Priority | Acceptance |
|---|---|---|---|
| JOB-01 | Upload a resume as **PDF or Word, inside the chat** | P0 | PDF and DOCX both work. A `.doc` file gets a clear message. |
| JOB-02 | **Analyse the resume** for skills, experience and qualifications | P0 | The profile is shown to the user |
| JOB-03 | Get relevant jobs from the **Alumnx Jobs portal through MCP**, called from **our own agent**, not through a chat app's connector | P0 | Logged calls to `search_jobs_by_resume` and `search_jobs_by_keyword` |
| JOB-04 | **Show the recommended jobs with the link the portal returned** | P0 | Each card's link opens alumnx.com/jobs/<id> |
| JOB-05 | **Our own filtering and ranking.** Showing the portal's results unchanged gets only basic marks. | P0 (scored) | Rule scores and Gemini re-rank. No job ≥ 2 years outside the candidate's range in the top 3. |
| JOB-06 | Keyword search works, e.g. "find React jobs" | P0 | Comes from the MCP guide's checklist |
| JOB-07 | Follow-up questions about the jobs, e.g. "which skills should I highlight?" | P1 | Shown in the guide's screenshot |
| JOB-08 | **Never call `post_job`** | P0 rule | A guard blocks it and a unit test proves it |

## 5. Scope 3: dashboard, feedback and sentiment

| ID | Requirement | Priority | Acceptance |
|---|---|---|---|
| DASH-01 | Show the **types of questions** users ask | P0 | Chart of categories |
| DASH-02 | Show **sentiment analysis** of conversations | P0 | Sentiment chart |
| DASH-03 | Track **user satisfaction and how feedback is spread** | P0 | Share of happy, neutral and not happy |
| DASH-04 | Show **token usage and estimated cost** | P0 | Totals, plus trend by day and by stage |
| DASH-05 | **Analytics per conversation** | P0 | Table with a detail view for each conversation |
| FB-01 | Collect feedback on responses: **Happy / Neutral / Not happy** | P0 | Three buttons under each bot reply |
| FB-02 | **Work out sentiment with AI** when the user gives none | P0 | Every user turn gets an AI evaluation |
| FB-03 | **Clearly separate "Human provided" from "AI evaluated"** | P0 | Separate tables, separate labels, a feedback-source chart |

## 6. General and non-functional

| ID | Requirement | Priority |
|---|---|---|
| GEN-01 | A WhatsApp-style experience: bubbles, ticks, timestamps, chat list, attach button | P0 |
| GEN-02 | Resume upload and job recommendations work **inside the chat** | P0 |
| GEN-03 | Every must-have works **end to end on the live link** (30 points) | P0 |
| SEC-01 | API keys and the MCP link live only in **environment variables**: never in code, GitHub or the video | P0 rule |
| SEC-02 | Test only with your own resume or a made-up one | P0 rule |
| SEC-03 | **Keys and resumes are handled safely** (part of the 10 points) | P0 (scored) |
| COST-01 | **Token costs are tracked** (part of the 10 points) | P0 (scored) |
| NFR-01 | Readable code with clear reasons for choices (20 points) | P0 (scored) |
| NFR-02 | The README explains the architecture and decisions | P1 |
| NFR-03 | Low running cost | P1 (user's requirement) |
| NFR-04 | Production-grade reliability, security and caching | P1 (user's requirement) |

## 7. Where the 100 points come from

| Area | Points | Requirements that earn them |
|---|---|---|
| Working product | 30 | GEN-03, KB-01…06, JOB-01…04, DASH-*, FB-* |
| Answer and job-match quality | 25 | KB-01, KB-02, KB-07, JOB-05 (the main lever) |
| Technical decisions | 20 | NFR-01, NFR-02, the decision records (ADRs) |
| Architecture, video, explanation | 15 | DEL-01, DEL-04. Open with Alumnx's problem, not the technology. |
| Cost and security | 10 | COST-01, SEC-01, SEC-03 |

## 8. Ambiguities, with the assumption we're making

| # | Question | Assumption until answered | Ask in |
|---|---|---|---|
| A-1 | May we use `match_jobs`? It's read-only, but the guide names only two tools. | Don't use it | WhatsApp group |
| A-2 | The KB says the hunt starts 28 Dec and interns are announced by 6 Jan; the About doc and guide say 29 Dec and 7 Jan | Index only the KB and point Talent Hunt questions to the group | WhatsApp group |
| A-3 | Does "Word format" include old `.doc` files? | Accept `.docx`; reject `.doc` with a helpful message | WhatsApp group |
| A-4 | Is a login required? | Yes: it gives per-user history, and the guide expects a test login | none |
| A-5 | Can there be more than one KB document? | One KB, indexed with a version hash | none |
