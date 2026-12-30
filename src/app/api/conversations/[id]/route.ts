import { getSession } from "@/server/auth/session";
import { getConversation } from "@/server/chat/conversations";
import { sql } from "@/server/infra/db";
import { sameOrigin } from "@/server/auth/security";
import { isAdmin, messageFor } from "@/server/auth/visibility";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const s = await getSession();
  if (!s) return Response.json({ error: "Please log in." }, { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: "Not found" }, { status: 404 });
  const c = await getConversation(s.userId, id);
  if (!c) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ ...c, messages: c.messages.map((m) => messageFor(s, m)), totalCostUsd: isAdmin(s) ? c.totalCostUsd : undefined });
}

/** Deletes one of the user's own conversations (messages, feedback and sentiment cascade). Cost rows are kept
 *  without the link, so the daily budget and dashboard totals stay true. */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return Response.json({ error: "Bad origin." }, { status: 403 });
  const s = await getSession();
  if (!s) return Response.json({ error: "Please log in." }, { status: 401 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return Response.json({ error: "Not found" }, { status: 404 });
  const rows = await sql.transaction([
    sql`update core.usage set conversation_id = null, message_id = null where conversation_id = ${id} and user_id = ${s.userId}`,
    sql`delete from core.conversations where id = ${id} and user_id = ${s.userId} returning id`,
  ]);
  return (rows[1] as unknown[]).length ? Response.json({ ok: true }) : Response.json({ error: "Not found" }, { status: 404 });
}
