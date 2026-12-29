# Cost model

**Goal: under $5 total for the whole hunt (dev, evals and judging), with $0 for infrastructure.**

Prices below were read from the official pages on **29 Dec 2026**; links are in §5. They are written into `lib/llm/pricing.ts` with that date, and the app computes cost from the token counts Gemini reports for each call. Nothing is hard-coded per message.

## 1. Model prices (Standard paid tier, USD per 1 million tokens)

| Model | Input | Output (incl. thinking) | Used for | Tested working |
|---|---|---|---|---|
| `gemini-3.1-flash-lite` | $0.25 | $1.50 | Planner, sentiment, summary and title | ✅ (no thinking tokens) |
| `gemini-3.5-flash-lite` | $0.30 | $2.50 | **Composer** (answers), resume profile | ✅ (no thinking tokens) |
| `gemini-3.8-flash` | **$0.75 until 31 Dec 2026, then $1.50 from 1 Jan 2027** | **$3.75, then $7.50** | Job re-ranking only | ✅ (80 thinking tokens on "ok") |
| `gemini-3.6-flash` (what the `gemini-3.5-flash` alias currently points to) | $0.75 → $1.50 | $3.75 → $7.50 | Fallback for 3.8 | ✅ |
| `gemini-embedding-2` | $0.20 (text; from the page summary, not verbatim) | — | KB and query embeddings | ✅ (768 dimensions) |
| `gemini-2.5-flash`, `gemini-2.5-flash-lite` | — | — | **Not usable:** "no longer available to new users" | ❌ |

**Free tier:** all of these are free of charge on the free tier, **but the pricing page says free-tier content "is used to improve our products". The paid tier says it isn't.** So:
- **Development and evals:** free tier, with **made-up data only**.
- **Live app with real users' resumes:** paid tier, through the Alumnx credits. If the credits don't arrive, turn on billing with a $5 budget alert.

## 2. Why these models (the low-cost logic)

- **Planner and sentiment** are short classification jobs. Flash-Lite 3.1 is the cheapest model that answers, and it used no thinking tokens.
- **Composer:** the answer is mostly copying facts from 5 retrieved KB chunks. Lite models do that well.
  - It runs on 3.5 Flash-Lite **unless the eval shows it below 90% fact accuracy**. Only then do we upgrade it to 3.8 Flash, which costs about 5× more on input and 3× more on output.
  - The 30-question eval decides, not guesswork. That's the FDE way to pick a model.
- **Job re-ranking** is the hardest reasoning step (weighing experience against skills against role) and drives the 25-point job-match area. This is where 3.8 Flash earns its price, with a thinking budget capped at 512 tokens.
- **Resume profile:** structured extraction is easy, so it runs on 3.5 Flash-Lite.

## 3. Cost per action (2027 prices)

Token counts are estimates until the app measures them; the dashboard will show the real numbers.

**One KB answer**

| Stage | Model | In | Out | Cost |
|---|---|---|---|---|
| Planner | 3.1 Flash-Lite | 700 | 80 | $0.0003 |
| Embed query | embedding-2 | 20 | — | ~$0 (and cached) |
| Composer | 3.5 Flash-Lite | 2,500 | 250 | $0.0014 |
| Sentiment (after the reply) | 3.1 Flash-Lite | 600 | 40 | $0.0002 |
| Summary (every 6th turn) | 3.1 Flash-Lite | — | — | ~$0.0001 |
| **Total** | | | | **≈ $0.002** |

That's about ₹0.17 at ₹85 to the dollar. With the composer on 3.8 Flash it would be ≈ $0.0073.

**One resume upload, start to job cards**

| Stage | Model | In | Out (+thinking) | Cost |
|---|---|---|---|---|
| Planner | 3.1 Flash-Lite | 800 | 100 | $0.0004 |
| Profile | 3.5 Flash-Lite | 3,000 | 500 | $0.0022 |
| MCP searches ×4 | none | — | — | $0 |
| Re-rank 15 jobs | 3.8 Flash | 2,500 | 900 + 300 | $0.0128 |
| Composer | 3.5 Flash-Lite | 1,500 | 300 | $0.0012 |
| Sentiment | 3.1 Flash-Lite | 600 | 40 | $0.0002 |
| **Total** | | | | **≈ $0.017** |

That's about ₹1.45 per resume.

## 4. Budget for the hunt

| Item | Volume | Cost |
|---|---|---|
| Development testing | 500 KB answers + 50 resumes | $1.85 (free tier: $0) |
| Evals | 30 KB questions × 10 runs + 40 planner cases × 5 + 2 resumes × 10 | ~$1.20 (free tier: $0) |
| Judging and demo | 300 KB answers + 50 resumes | $1.45 |
| **Total worst case (all paid)** | | **≈ $4.50** |

**Infrastructure: $0.** All free plans; the limits that matter:

| Service | Free plan limits that matter | Our expected use |
|---|---|---|
| Vercel Hobby | Function up to 300 s; **request body 4.5 MB**; **cron at most once a day**; one region | Resume limit is 4 MB; the sweep also runs when the dashboard loads |
| Neon Free | 100 CU-hours a month per project; 1 GB storage; **scales to zero after 5 min idle** (so the first query after a pause is slower) | Well under. Warm it up before the demo. |
| Upstash Free | **500K commands a month**, 250 MB, 1 database | About 8 commands per message, so roughly 60K messages a month of headroom |
| Upstash QStash | **1,000 messages a day** (each retry counts), 10 schedules, dead-letter queue kept 3 days, 1 MB messages | About 2.5 deliveries per chat message + 96 a day for schedules, so about 350 chat messages a day. Dev uses the local QStash server. Pay-as-you-go is $1 per 100K if ever needed. |
| Vercel (2 projects: `web`, `worker`) | Hobby limits per project, as above | $0 |
| GitHub | Free Actions minutes for public repos | CI on each push |

## 5. Cost controls in the code

1. Cost = input × in_price + (output + thinking) × out_price + cached × cache_price. Written per call into `llm_usage` with the model that actually answered.
2. Thinking budgets per stage: 0 for Lite models; 512 for re-rank.
3. Output caps per stage: planner 200, composer 600, re-rank 1,500, profile 800.
4. Cache: answers 24 h, embeddings 7 days, MCP results 10 min (see [caching-and-redis.md](../05-performance/caching-and-redis.md)).
5. Daily budget per user, default **$0.25**. The `budget:{user}:{date}` counter lives in Redis; Postgres is the record of truth.
6. Input caps: 2,000 characters per message, 20k characters of resume text.
7. Fallbacks only after real failures (429 or 5xx), and each fallback is logged so cost surprises are visible.

**Sources** (read 29 Dec 2026): aistudio.google.com/docs/pricing (redirect from ai.google.dev), aistudio.google.com/docs/rate-limits (free-tier per-model limits are not listed there; they're shown per project in the AI Studio dashboard), upstash.com/pricing/redis, neon.com/pricing, vercel.com/docs/functions/limitations, vercel.com/docs/cron-jobs/usage-and-pricing, vercel.com/docs/regions.
