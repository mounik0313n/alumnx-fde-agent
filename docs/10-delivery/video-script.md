# Video outline (target 2:45)

This section is scored on understanding the customer's problem and explaining simply, so lead with Alumnx's problem, not the technology.

| Time | Show | Say (in short) |
|---|---|---|
| 0:00–0:20 | The app on a phone-sized screen | "Alumnx answers the same questions all day (fees, dates, curriculum), and learners want jobs that actually fit them. I built them an assistant that answers only from their Knowledge Base, matches resumes to their job board, and shows them what people ask and how they feel." |
| 0:20–0:55 | KB chat: a question, a follow-up, the source, ⓘ cost, then an "EMI?" refusal | "Answers cite the KB section they came from. If it's not in the KB, it says so. Every reply shows its tokens and cost per stage." |
| 0:55–1:35 | Upload Riya's resume → progress → 6 cards → "which skills should I highlight?" | "The portal's own matching put a freshers' role first for a 3-year engineer. I fetch from the portal, then rank by experience fit, skill overlap and location, and have Gemini re-rank. Here's the before and after." |
| 1:35–2:00 | Dashboard: categories, human vs AI sentiment, cost by stage, agreement figure | "Human ratings and AI-inferred sentiment are kept separate, and I measure how often the AI agrees with users." |
| 2:00–2:30 | The agent flow diagram | "A planner agent picks tools; code runs them with timeouts and retries; a composer writes the reply only from tool results, and a grounding check blocks uncited facts. Redis handles rate limits, budgets and caching." |
| 2:30–2:45 | The eval report and costs | "On a 30-question eval: X% facts correct, 6 of 6 correct refusals. About 0.2 rupees per answer. Keys stay server-side, resumes are never stored, and post_job is blocked in code." |
