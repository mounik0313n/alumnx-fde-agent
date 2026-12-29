import { sql } from "./db";
import { UserFacingError } from "./types";

const PER_MINUTE = 8;

/** Rate limit and daily cost budget, from Postgres (Redis is optional at this scale). */
export async function checkLimits(userId: string) {
  if (process.env.SKIP_LIMITS === "1") return; // eval scripts only, never set in the app
  const [r] = (await sql`
    select
      (select count(*)::int from core.messages m join core.conversations c on c.id = m.conversation_id
        where c.user_id = ${userId} and m.role = 'user' and m.created_at > now() - interval '1 minute') as recent,
      (select coalesce(sum(cost_usd), 0)::float from core.usage
        where user_id = ${userId} and created_at > date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata') as spent`) as { recent: number; spent: number }[];
  if (r.recent >= PER_MINUTE) throw new UserFacingError("You're sending messages quickly. Please wait a minute and try again.");
  const budget = Number(process.env.DAILY_BUDGET_USD ?? 0.25);
  if (r.spent >= budget) throw new UserFacingError("Today's usage limit for this account is reached. It resets at midnight IST.");
}
