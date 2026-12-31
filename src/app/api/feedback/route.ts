import { sameOrigin } from "@/server/auth/security";
import { getSession } from "@/server/auth/session";
import { sql } from "@/server/infra/db";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Bad origin." }, { status: 403 });
  const s = await getSession();
  if (!s) return Response.json({ error: "Please log in." }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { messageId?: string; rating?: string; comment?: string };
  if (!b.messageId || !/^[0-9a-f-]{36}$/i.test(b.messageId) || !["happy", "neutral", "unhappy"].includes(b.rating ?? "")) {
    return Response.json({ error: "Invalid feedback." }, { status: 400 });
  }
  // Only the owner of the conversation can rate its assistant messages.
  const own = await sql`select 1 from core.messages m join core.conversations c on c.id = m.conversation_id
    where m.id = ${b.messageId} and m.role = 'assistant' and not (m.meta ? 'error') and c.user_id = ${s.userId}`;
  if (!own.length) return Response.json({ error: "Not found" }, { status: 404 });
  await sql`insert into core.feedback (message_id, user_id, rating, comment)
    values (${b.messageId}, ${s.userId}, ${b.rating}, ${b.comment?.slice(0, 500) ?? null})
    on conflict (message_id) do update set rating = excluded.rating, comment = excluded.comment, created_at = now()`;
  return Response.json({ ok: true });
}
