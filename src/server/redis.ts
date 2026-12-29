import { Redis } from "@upstash/redis";
import { Ratelimit } from "@upstash/ratelimit";

// Upstash Redis over HTTPS (works in serverless functions). Used for: per-user message rate limit,
// sign-in throttling, daily spend counters and the read-through cache.
// Not configured (no UPSTASH_REDIS_REST_URL / TOKEN): every caller falls back to Postgres, so the app
// still runs. Redis down: callers catch the error and fall back too. Redis is a speed layer, never the
// only copy of anything: core.usage in Postgres stays the source of truth for cost.

let client: Redis | null | undefined;
export function redis(): Redis | null {
  if (client !== undefined) return client;
  // UPSTASH_* when set by hand; KV_REST_API_* when added through the Vercel Marketplace integration.
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  client = url && token ? new Redis({ url, token, retry: { retries: 1 } }) : null;
  return client;
}
export const redisEnabled = () => redis() !== null;

const limiters = new Map<string, Ratelimit>();
/** Sliding-window limiter, one per (max, window). `prefix` keeps keys of different limits apart. */
export function limiter(prefix: string, max: number, window: `${number} ${"s" | "m" | "h"}`): Ratelimit | null {
  const r = redis();
  if (!r) return null;
  const k = `${prefix}:${max}:${window}`;
  if (!limiters.has(k)) limiters.set(k, new Ratelimit({ redis: r, limiter: Ratelimit.slidingWindow(max, window), prefix: `rl:${prefix}`, analytics: false }));
  return limiters.get(k)!;
}

/** IST calendar day, the budget period. */
export const istDay = (d = new Date()) => new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
export const spendKey = (who: string, day = istDay()) => `spend:${day}:${who}`;
