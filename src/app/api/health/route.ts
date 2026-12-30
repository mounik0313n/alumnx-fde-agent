import { sql } from "@/server/infra/db";
import { queueEnabled } from "@/server/worker/queue";
import { redisEnabled } from "@/server/infra/redis";

// Warm-up ping: wakes the function and the database. Also tells the E2E workflow which commit is live
// and which optional services are on (no secrets, no values).
export async function GET() {
  const t = Date.now();
  await sql`select 1`;
  return Response.json({
    ok: true, dbMs: Date.now() - t,
    commit: (process.env.VERCEL_GIT_COMMIT_SHA ?? "local").slice(0, 7),
    redis: redisEnabled(), queue: queueEnabled(),
  });
}
