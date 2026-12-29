# Architecture form: paste-ready answers

**Form:** https://forms.gle/6LDgVJLk9NKWiH869
**Deadline:** 2 Jan 2027, 23:59:59 IST. Aim for 30 Dec.

You fill in **Full name, Email and Phone number** yourself, and you click **Submit** yourself.

---

## Your agent

> It is a WhatsApp style web chat for Alumnx learners. It does three things.
>
> First, it answers questions about courses, fees, dates and careers using only the Alumnx Knowledge Base, and every answer shows which section it came from. If the KB doesn't have the answer, it says so and points to support@alumnx.com instead of guessing. It remembers the chat for follow up questions and shows the tokens and cost of every answer.
>
> Second, you can upload your resume as a PDF or Word file. It reads your skills and experience, pulls jobs from the Alumnx Jobs MCP server and ranks them with my own scoring. I tested the portal's own ranking and it put a fresher role first for someone with 3 years of experience, so I rank on experience, skills and location and then let Gemini check the shortlist again. You get the top 6 jobs, why each one fits you, and the skills you are missing.
>
> Third, an admin dashboard shows what people ask about, the feedback users give (Happy, Neutral, Not happy) next to the sentiment the AI detected, kept in two separate columns, and the cost by day, by stage and by conversation. You can open any conversation and see it in full.

## Architecture

> Every message goes through the same steps. A guard checks login, rate limits, the daily cost budget and the file type. The app then loads the recent chat, a short summary of older messages and the saved resume profile.
>
> A planner (Gemini 3.1 Flash Lite) works out what the question is about and which tools to call, at most three. The KB search starts at the same time, so the first word comes back faster. The tools are search_kb, analyse_resume, find_jobs and get_profile. Each one has an 8 second timeout and 2 retries.
>
> A composer (Gemini 3.5 Flash Lite) writes the reply using only what the tools returned and streams it to the user. Before anything is shown, plain code checks that every source it cites was actually retrieved and that every number, date and fee in the answer appears in those sources. If not, it tries once more, and then says it doesn't know rather than make something up.
>
> KB search combines vector search and keyword search in Postgres and keeps the top 5 sections. On day one I will test this against putting the whole KB in the prompt and keep whichever answers more accurately.
>
> Job matching: the resume becomes a profile with contact details removed. I run 4 searches on the MCP server, remove duplicates, score each job on experience, skills and location, and Gemini 3.8 Flash reorders the top 15. The final score is 40% Gemini, 30% skills, 20% experience and 10% location.
>
> Background work like sentiment and summaries is separate worker code. Each message and its event are saved in one database write, so nothing gets lost. For now the worker runs right after the reply. Once the core product is stable it moves to its own service, with Upstash QStash delivering the events, so a worker failure can never break the chat.
>
> Data lives in Neon Postgres. The dashboard reads the live tables, so a new chat shows up straight away. Every model call is logged with its stage, model, tokens, cost and time taken.

## Your tools

> Models: all Google Gemini, one fixed model per job to keep cost low. 3.1 Flash Lite for planning, sentiment and summaries. 3.5 Flash Lite for answers and reading resumes. 3.8 Flash only for job ranking. Gemini Embedding 2 for KB search. If a model hits a rate limit, a backup model takes over.
>
> Alumnx Jobs MCP server: I only use search_jobs_by_resume and search_jobs_by_keyword. post_job is blocked in code.
>
> Stack: Next.js 15 with TypeScript, Vercel AI SDK, the official MCP TypeScript SDK, Neon Postgres with pgvector, Upstash Redis for rate limits and caching, Upstash QStash once the worker runs on its own, Drizzle, Zod and Recharts. Hosted on Vercel in Singapore. GitHub Actions runs tests and a secret scan on every push, and Docker Compose runs it locally.
>
> Quality: a 30 question KB test (right facts and correct refusals), a job ranking test, and response time logged on every message. Cost is about $0.002 per answer and $0.017 per resume, and everything runs on free plans.

## Upload your flowchart (up to 10 images)

Upload these, in this order, from `docs/10-delivery/flowchart-images/`:

1. `01-agent-process-flowchart.png`: **the main flowchart.** Start/end, every decision (allowed? which tools? good KB match? portal answered? every source retrieved?), the agent and its 4 tools, with logos.
2. `02-architecture-with-logos.png`: services and tools: web and worker on Vercel, Gemini, Alumnx Jobs MCP, Upstash Redis and QStash, Neon Postgres.
3. `03-job-matching-flow.png`: how jobs are matched and ranked.
4. `04-deployment-decoupled.png`: where it runs (two services, event bus, data layers).
5. `05-agent-components.png` (optional): the agent's parts in one view.

Interactive version (private to you until you share it from claude.ai): https://claude.ai/artifact/MoJJHC3zEbwcxeWJcUKW8u
