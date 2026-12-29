import { verifyLogin, startSession } from "@/server/auth";

const attempts = new Map<string, { n: number; at: number }>();

export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const a = attempts.get(ip);
  if (a && a.n >= 10 && Date.now() - a.at < 15 * 60_000) {
    return Response.json({ error: "Too many attempts. Try again in 15 minutes." }, { status: 429 });
  }
  const body = (await req.json().catch(() => ({}))) as { username?: string; password?: string };
  const s = await verifyLogin(String(body.username ?? ""), String(body.password ?? ""));
  if (!s) {
    attempts.set(ip, { n: (a?.n ?? 0) + 1, at: Date.now() });
    return Response.json({ error: "Wrong username or password." }, { status: 401 });
  }
  attempts.delete(ip);
  await startSession(s);
  return Response.json({ ok: true });
}
