import { verifyLogin, startSession } from "@/server/auth";
import { sql } from "@/server/db";
import { hashIp, sameOrigin } from "@/server/security";

const MAX_FAILURES = 10;
const WINDOW_MIN = 15;

export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Bad origin." }, { status: 403 });
  const ip = hashIp(req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local");
  // Throttle in Postgres so it holds across serverless instances; the IP is stored only as an HMAC.
  const rows = (await sql`select failures, first_at > now() - make_interval(mins => ${WINDOW_MIN}) as recent
    from core.login_attempts where ip_hash = ${ip}`) as { failures: number; recent: boolean }[];
  if (rows[0]?.recent && rows[0].failures >= MAX_FAILURES) {
    return Response.json({ error: `Too many attempts. Try again in ${WINDOW_MIN} minutes.` }, { status: 429 });
  }
  const body = (await req.json().catch(() => ({}))) as { username?: string; password?: string };
  const s = await verifyLogin(String(body.username ?? "").slice(0, 100), String(body.password ?? "").slice(0, 200));
  if (!s) {
    await sql`insert into core.login_attempts (ip_hash, failures, first_at) values (${ip}, 1, now())
      on conflict (ip_hash) do update set
        failures = case when core.login_attempts.first_at > now() - make_interval(mins => ${WINDOW_MIN}) then core.login_attempts.failures + 1 else 1 end,
        first_at = case when core.login_attempts.first_at > now() - make_interval(mins => ${WINDOW_MIN}) then core.login_attempts.first_at else now() end`;
    return Response.json({ error: "Wrong username or password." }, { status: 401 });
  }
  await sql`delete from core.login_attempts where ip_hash = ${ip}`;
  await startSession(s);
  return Response.json({ ok: true });
}
