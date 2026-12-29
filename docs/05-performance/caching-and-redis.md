# Caching, rate limiting and Redis

## 1. Do we actually need Redis? (honest answer)

**For correctness, no. For production-grade behaviour on serverless, yes, and it's free.**

- Vercel functions are stateless and run as many copies at once. An in-memory rate limiter or cache in one copy is invisible to the others, so it doesn't really limit anything.
- Atomic counters (rate limits, daily budgets), short-lived locks and shared caches need one shared, fast store.
- Postgres *can* do all of this at our scale, but every chat message would then add 3–5 extra writes to Neon. It would also keep Neon awake, adding compute hours and cold starts.
- Upstash Redis is serverless (HTTP-based, so there's no connection pool to manage from Vercel functions), costs $0 on the free plan (500K commands a month), and `@upstash/ratelimit` is a widely used, well-tested library.

**Decision:** use Upstash Redis for **ephemeral, rebuildable state only**. Postgres stays the **record of truth**. If Redis disappeared, we'd lose caches and counters, never data. ([ADR-005](../03-architecture/decisions/ADR-005-redis.md))

## 2. Keys (all prefixed `ax:` and namespaced by environment)

| Key | Type / command | TTL | Purpose | If Redis is down |
|---|---|---|---|---|
| `ax:{env}:rl:user:{uid}` | `@upstash/ratelimit` sliding window, 20 per 60 s | auto | Per-user message rate | Fail **open**, with a fallback limiter in each function instance, and log it |
| `ax:{env}:rl:ip:{ipHash}` | sliding window, 60 per 60 s | auto | Login and abuse protection, IP hashed with a salt | Fail open (as above) |
| `ax:{env}:rl:login:{ipHash}` | fixed window, 10 per 15 min | auto | Slows password guessing | Fail **closed**: refuse logins briefly |
| `ax:{env}:budget:{uid}:{yyyymmdd}` | `INCRBYFLOAT` micro-dollars | 48 h | Daily cost budget per user | Fall back to a Postgres `SUM` over today's `llm_usage` |
| `ax:{env}:idem:{clientMsgId}` | `SET NX` | 10 min | A retried message isn't processed twice | The Postgres unique index on `messages.client_id` still catches it |
| `ax:{env}:cache:ans:{kbVer}:{sha256(normQuery)}` | JSON string | 24 h | Answers to repeated FAQs | Miss → compute normally |
| `ax:{env}:cache:emb:{model}:{sha256(text)}` | JSON float array | 7 days | Query embeddings | Miss → embed |
| `ax:{env}:cache:mcp:{tool}:{sha256(args)}` | JSON | 10 min | Portal results (the board changes slowly) | Miss → call the portal |
| `ax:{env}:cb:mcp` | hash `{fails, openedAt}` | 60 s | Circuit breaker for the portal | Breaker disabled; plain timeouts still apply |
| `ax:{env}:lock:sweep` | `SET NX EX 60` | 60 s | Only one sentiment and summary sweep runs at a time | The sweep is idempotent anyway |
| `ax:{env}:cache:dash:{range}:{lastMessageId}` | JSON | 5 min | Dashboard aggregates; **the key includes the latest message id, so any new message shows at once** (ADR-010) | Query Postgres directly |
| `ax:{env}:spec:kb:{requestId}` | JSON | 30 s | Results of the KB search started in parallel with the planner (ADR-013) | Search again |

## 3. What we never cache, and why

| Never cached | Why |
|---|---|
| Resume text, files or profiles | Personal data. They live only in memory, or in Postgres with consent. |
| Answers that are refusals or failed the grounding check | They'd stick around after the KB is fixed |
| Answers that depend on the user's profile ("my skills…") | Personal, and they change per user |
| Chat responses at the HTTP or CDN layer | `Cache-Control: no-store` on every `/api/*` route that handles chat, profile or dashboard data |

## 4. Keeping caches correct

- **The KB version is in the answer cache key** (the content hash from the ingest script). Re-ingesting a changed KB automatically retires every old answer. Nothing has to be flushed by hand.
- **Normalised query:** the planner's `standalone_query`, lowercased, with punctuation and extra spaces removed. "When does the next cohort start?" and "when does the next cohort start" share one entry.
- **The model name is part of the embedding cache key**, so changing models can never mix vector spaces.
- MCP results expire after 10 minutes, so new jobs appear quickly.

## 5. Other caching layers

| Layer | What |
|---|---|
| Browser and CDN | Static JS, CSS and fonts are cached forever with hashed file names (Vercel does this by default); the HTML is revalidated |
| Postgres | Indexes are the cache: HNSW on embeddings, GIN on full-text, B-tree on `(user_id, updated_at)`, `(conversation_id, created_at)`, `(created_at)` for the dashboard |
| Gemini | Not needed: our prompts are short, so per-request context caching wouldn't pay off. Noted as a future option if the KB grows. |
| Function memory | The KB version hash and the price table are loaded once per warm function instance |

## 6. Redis security

- Connect only over TLS (Upstash REST over HTTPS). The token lives in env vars `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`, server-only.
- **No personal data in Redis.** IPs are stored as salted hashes, users as internal ids only.
- A separate key prefix per environment (`dev`, `prod`), or a separate database once we upgrade from the free plan's single database.
- Values are small JSON with a TTL on every key. Nothing in Redis lives forever.

## 7. Command budget check

About 8 Redis commands per chat message: 2–3 for rate limiting, 1 for the budget, 1 for the idempotency key, and 2–3 cache reads or writes. The free plan's 500K commands a month covers about **60,000 messages a month**, roughly 100× what the hunt needs.
