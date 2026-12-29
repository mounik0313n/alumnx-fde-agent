import { getSession } from "@/server/auth";
import { listConversations } from "@/server/conversations";

export async function GET() {
  const s = await getSession();
  if (!s) return Response.json({ error: "Please log in." }, { status: 401 });
  return Response.json(await listConversations(s.userId));
}
