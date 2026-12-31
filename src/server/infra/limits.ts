import { sql } from "./db";
import { UserFacingError } from "@/server/types";
import { limiter, redis, spendKey } from "./redis";

const PER_MINUTE = 8;
// The shared admin is one account for every judge at once, so it gets a wider per-minute window.
const ADMIN_PER_MINUTE = 24;
const BUSY = "You're sending messages quickly. Please wait a minute and try again.";
const USER_CAP = "Today's usage limit for this account is reached. It resets at midnight IST.";
const ALL_CAP = "The assistant has reached today's overall usage limit. It resets at midnight IST.";

/** Rate limit and daily cost budgets: Upstash Redis when configured (one round trip), else Postgres. */
/** The shared demo admin is one account for every judge, so it skips the per-account cap (the global cap still applies). */
export async function checkLimits(userId: string, role: "user" | "admin" = "user") {
  if (process.env.SKIP_LIMITS === "1") return; // eval scripts only, never set in the app
  const userBudget = Number(process.env.DAILY_BUDGET_USD ?? 0.25);
  // Global cap: guest accounts are free to create, so the whole app also has a daily ceiling.
  const globalBudget = Number(process.env.GLOBAL_DAILY_BUDGET_USD ?? 3);

  const rl = role === "admin" ? limiter("msg-admin", ADMIN_PER_MINUTE, "1 m") : limiter("msg", PER_MINUTE, "1 m");
  if (rl) {
    try {
      const [{ success }, spent] = await Promise.all([rl.limit(userId), spendToday(userId)]);
      if (!success) throw new UserFacingError(BUSY);
      if (role !== "admin" && spent.user >= userBudget) throw new UserFacingError(USER_CAP);
      if (spent.all >= globalBudget) throw new UserFacingError(ALL_CAP);
      return;
    } catch (e) {
      if (e instanceof UserFacingError) throw e;
      console.error("redis limits failed, using Postgres", e);
    }
  }

  const [r] = (await sql`
    select
      (select count(*)::int from core.messages m join core.conversations c on c.id = m.conversation_id
        where c.user_id = ${userId} and m.role = 'user' and m.created_at > now() - interval '1 minute') as recent,
      (select coalesce(sum(cost_usd), 0)::float from core.usage
        where user_id = ${userId} and created_at > date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata') as spent,
      (select coalesce(sum(cost_usd), 0)::float from core.usage
        where created_at > date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata') as all_spent`) as
    { recent: number; spent: number; all_spent: number }[];
  if (r.recent >= (role === "admin" ? ADMIN_PER_MINUTE : PER_MINUTE)) throw new UserFacingError(BUSY);
  if (role !== "admin" && r.spent >= userBudget) throw new UserFacingError(USER_CAP);
  if (r.all_spent >= globalBudget) throw new UserFacingError(ALL_CAP);
}

/** True when today's global budget is used up. Background work (sentiment, summaries) checks this before spending. */
export async function overGlobalBudget(): Promise<boolean> {
  if (process.env.SKIP_LIMITS === "1") return false;
  const cap = Number(process.env.GLOBAL_DAILY_BUDGET_USD ?? 3);
  const r0 = redis();
  if (r0) {
    try { const a = await r0.get<number | string>(spendKey("all")); if (a !== null) return Number(a) >= cap; } catch { /* use Postgres */ }
  }
  const [r] = (await sql`select coalesce(sum(cost_usd), 0)::float as s from core.usage
    where created_at > date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'`) as { s: number }[];
  return r.s >= cap;
}

/** Today's spend from Redis counters. A missing counter (first use today, or Redis was emptied) is seeded from Postgres. */
async function spendToday(userId: string): Promise<{ user: number; all: number }> {
  const r = redis()!;
  const uk = spendKey(userId), ak = spendKey("all");
  const [u, a] = await r.mget<(number | string | null)[]>(uk, ak);
  const seed = async (key: string, who: string | null) => {
    const [row] = (await sql`select coalesce(sum(cost_usd), 0)::float as s from core.usage
      where (${who}::uuid is null or user_id = ${who}::uuid)
        and created_at > date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'`) as { s: number }[];
    await r.set(key, row.s, { ex: 2 * 86400, nx: true });
    return row.s;
  };
  return {
    user: u === null ? await seed(uk, userId) : Number(u),
    all: a === null ? await seed(ak, null) : Number(a),
  };
}

/** Called after every model call: keeps the Redis spend counters in step with core.usage (the source of truth). */
export async function addSpend(userId: string | null | undefined, usd: number) {
  const r = redis();
  if (!r || !(usd > 0)) return;
  try {
    const p = r.pipeline();
    for (const k of [spendKey("all"), ...(userId ? [spendKey(userId)] : [])]) {
      p.incrbyfloat(k, usd);
      p.expire(k, 2 * 86400);
    }
    await p.exec();
  } catch (e) {
    console.error("spend counter failed", e);
  }
}

/** Sign-in throttle per hashed IP. Returns true when the caller is over the limit. */
export async function overSignInLimit(key: string, max: number, windowSec: number): Promise<boolean> {
  const rl = limiter("signin", max, `${windowSec} s`);
  if (rl) {
    try { return !(await rl.limit(key)).success; } catch (e) { console.error("redis throttle failed, using Postgres", e); }
  }
  const [row] = (await sql`insert into core.login_attempts (ip_hash, failures, first_at) values (${key}, 1, now())
    on conflict (ip_hash) do update set
      failures = case when core.login_attempts.first_at > now() - make_interval(secs => ${windowSec}) then core.login_attempts.failures + 1 else 1 end,
      first_at = case when core.login_attempts.first_at > now() - make_interval(secs => ${windowSec}) then core.login_attempts.first_at else now() end
    returning failures`) as { failures: number }[];
  return row.failures > max;
}
