import { getSession } from "@/server/auth";
import { getConversation } from "@/server/conversations";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await getSession();
  if (!s) return Response.json({ error: "Please log in." }, { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: "Not found" }, { status: 404 });
  const c = await getConversation(s.userId, id);
  return c ? Response.json(c) : Response.json({ error: "Not found" }, { status: 404 });
}
