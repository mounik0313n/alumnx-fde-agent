import { getSession } from "@/server/auth/session";
import { listConversations } from "@/server/chat/conversations";
import { summaryFor } from "@/server/auth/visibility";

export async function GET() {
  const s = await getSession();
  if (!s) return Response.json({ error: "Please log in." }, { status: 401 });
  return Response.json((await listConversations(s.userId)).map((c) => summaryFor(s, c)));
}
