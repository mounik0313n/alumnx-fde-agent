import { demoSession, startSession } from "@/server/auth/session";
import { overSignInLimit } from "@/server/infra/limits";
import { hashIp, sameOrigin } from "@/server/auth/security";

// One-click sample login: { role: "candidate" | "admin" }. Throttled per (hashed) IP so nobody can mint
// thousands of guest accounts; each guest is still capped by the per-account and global daily budgets.
// 100 an hour: judges behind one office or venue network share an IP. Spend is bounded by the budgets, not this.
const MAX_PER_HOUR = 100;

export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Bad origin." }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as { role?: string };
  const role = body.role === "admin" ? "admin" : body.role === "candidate" ? "candidate" : null;
  if (!role) return Response.json({ error: "Pick Candidate or Admin." }, { status: 400 });

  const key = "demo:" + hashIp(req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local");
  if (await overSignInLimit(key, MAX_PER_HOUR, 3600)) {
    return Response.json({ error: "Too many sign-ins from this network. Try again in an hour." }, { status: 429 });
  }

  const s = await demoSession(role);
  if (!s) return Response.json({ error: "This sign-in is switched off." }, { status: 403 });
  await startSession(s);
  return Response.json({ ok: true, role: s.role });
}
