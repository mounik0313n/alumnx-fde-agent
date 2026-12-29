import { demoSession, startSession } from "@/server/auth";
import { sql } from "@/server/db";
import { hashIp, sameOrigin } from "@/server/security";

// One-click sample login: { role: "candidate" | "admin" }. Throttled per (hashed) IP so nobody can mint
// thousands of guest accounts; each guest is still capped by the per-account and global daily budgets.
const MAX_PER_HOUR = 30;

export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Bad origin." }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as { role?: string };
  const role = body.role === "admin" ? "admin" : body.role === "candidate" ? "candidate" : null;
  if (!role) return Response.json({ error: "Pick Candidate or Admin." }, { status: 400 });

  const key = "demo:" + hashIp(req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local");
  const [row] = (await sql`insert into core.login_attempts (ip_hash, failures, first_at) values (${key}, 1, now())
    on conflict (ip_hash) do update set
      failures = case when core.login_attempts.first_at > now() - interval '1 hour' then core.login_attempts.failures + 1 else 1 end,
      first_at = case when core.login_attempts.first_at > now() - interval '1 hour' then core.login_attempts.first_at else now() end
    returning failures`) as { failures: number }[];
  if (row.failures > MAX_PER_HOUR) return Response.json({ error: "Too many sign-ins from this network. Try again in an hour." }, { status: 429 });

  const s = await demoSession(role);
  if (!s) return Response.json({ error: "This sign-in is switched off." }, { status: 403 });
  await startSession(s);
  return Response.json({ ok: true, role: s.role });
}
