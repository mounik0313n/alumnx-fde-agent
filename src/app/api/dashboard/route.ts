import { getSession } from "@/server/auth/session";
import { getDashboard, RANGES, type Range } from "@/server/dashboard/queries";

export async function GET(request: Request) {
  const session = await getSession();
  if (!session) return Response.json({ error: "Please sign in." }, { status: 401 });
  if (session.role !== "admin") return Response.json({ error: "Admins only." }, { status: 403 });

  const r = new URL(request.url).searchParams.get("range") ?? "7d";
  const range: Range = (RANGES as string[]).includes(r) ? (r as Range) : "7d";
  try {
    const data = await getDashboard(range);
    return Response.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("dashboard failed", e);
    return Response.json({ error: "Could not load the dashboard." }, { status: 500 });
  }
}
