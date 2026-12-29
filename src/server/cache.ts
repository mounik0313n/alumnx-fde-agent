import { sql } from "./db";
import { redis } from "./redis";

/**
 * Read-through cache: Upstash Redis when configured (TTL handled by Redis), else Postgres (core.cache).
 * Keys must already be hashes: no raw resume text or user input. A cache failure never breaks the
 * request: it just falls through to `fn`.
 */
export async function cached<T>(key: string, ttlSeconds: number, fn: () => Promise<T>): Promise<{ value: T; hit: boolean }> {
  const r = redis();
  if (r) {
    try {
      // Wrapped in { v }: the client parses JSON-looking strings, and MCP results are JSON text.
      const hit = await r.get<{ v: T }>(`cache:${key}`);
      if (hit && typeof hit === "object" && "v" in hit) return { value: hit.v, hit: true };
    } catch { /* Redis unavailable: compute */ }
    const value = await fn();
    r.set(`cache:${key}`, { v: value }, { ex: ttlSeconds }).catch(() => {});
    return { value, hit: false };
  }
  try {
    const rows = (await sql`select value from core.cache where key = ${key} and expires_at > now()`) as { value: T }[];
    if (rows.length) return { value: rows[0].value, hit: true };
  } catch { /* cache unavailable: compute */ }
  const value = await fn();
  try {
    await sql`insert into core.cache (key, value, expires_at)
      values (${key}, ${JSON.stringify(value)}, now() + make_interval(secs => ${ttlSeconds}))
      on conflict (key) do update set value = excluded.value, expires_at = excluded.expires_at`;
  } catch { /* best effort */ }
  // Housekeeping: about 1 write in 50 clears expired rows, so the table stays small without a cron job.
  if (Math.random() < 0.02) sql`delete from core.cache where expires_at < now()`.catch(() => {});
  return { value, hit: false };
}
