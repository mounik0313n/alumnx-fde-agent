import { verifyLogin, startSession } from "@/server/auth/session";
import { sql } from "@/server/infra/db";
import { limiter } from "@/server/infra/redis";
import { hashIp, sameOrigin } from "@/server/auth/security";

const MAX_FAILURES = 10;
const WINDOW_MIN = 15;

/** Failed-password throttle per hashed IP: Upstash Redis when configured, else Postgres. Holds across instances. */
const failures = {
  async blocked(ip: string) {
    const rl = limiter("pwfail", MAX_FAILURES, `${WINDOW_MIN} m`);
    if (rl) { try { return (await rl.getRemaining(ip)).remaining <= 0; } catch { /* fall back */ } }
    const rows = (await sql`select failures, first_at > now() - make_interval(mins => ${WINDOW_MIN}) as recent
      from core.login_attempts where ip_hash = ${ip}`) as { failures: number; recent: boolean }[];
    return !!rows[0]?.recent && rows[0].failures >= MAX_FAILURES;
  },
  async add(ip: string) {
    const rl = limiter("pwfail", MAX_FAILURES, `${WINDOW_MIN} m`);
    if (rl) { try { await rl.limit(ip); return; } catch { /* fall back */ } }
    await sql`insert into core.login_attempts (ip_hash, failures, first_at) values (${ip}, 1, now())
      on conflict (ip_hash) do update set
        failures = case when core.login_attempts.first_at > now() - make_interval(mins => ${WINDOW_MIN}) then core.login_attempts.failures + 1 else 1 end,
        first_at = case when core.login_attempts.first_at > now() - make_interval(mins => ${WINDOW_MIN}) then core.login_attempts.first_at else now() end`;
  },
  async clear(ip: string) {
    const rl = limiter("pwfail", MAX_FAILURES, `${WINDOW_MIN} m`);
    if (rl) { try { await rl.resetUsedTokens(ip); return; } catch { /* fall back */ } }
    await sql`delete from core.login_attempts where ip_hash = ${ip}`;
  },
};

export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Bad origin." }, { status: 403 });
  const ip = hashIp(req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local");
  if (await failures.blocked(ip)) {
    return Response.json({ error: `Too many attempts. Try again in ${WINDOW_MIN} minutes.` }, { status: 429 });
  }
  const body = (await req.json().catch(() => ({}))) as { username?: string; password?: string };
  const s = await verifyLogin(String(body.username ?? "").slice(0, 100), String(body.password ?? "").slice(0, 200));
  if (!s) {
    await failures.add(ip);
    return Response.json({ error: "Wrong username or password." }, { status: 401 });
  }
  await failures.clear(ip);
  await startSession(s);
  return Response.json({ ok: true });
}
