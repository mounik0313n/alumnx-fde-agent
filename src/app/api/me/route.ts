import { getSession } from "@/server/auth/session";
import { sql } from "@/server/infra/db";
import { sameOrigin } from "@/server/auth/security";

/** "Delete my data": every conversation, message, rating, sentiment row and the saved resume profile.
 *  Cost rows stay, unlinked from the user, so spend totals stay true. Login itself is env-based, so it remains. */
export async function DELETE(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Bad origin." }, { status: 403 });
  const s = await getSession();
  if (!s) return Response.json({ error: "Please log in." }, { status: 401 });
  // The admin is one shared demo account: one visitor must not wipe what the others see.
  if (s.role === "admin") return Response.json({ error: "The shared admin account can't be wiped." }, { status: 403 });
  const r = await sql.transaction([
    sql`update core.usage set user_id = null, conversation_id = null, message_id = null where user_id = ${s.userId}`,
    sql`delete from core.profiles where user_id = ${s.userId}`,
    sql`delete from core.conversations where user_id = ${s.userId} returning id`,
  ]);
  return Response.json({ ok: true, conversationsDeleted: (r[2] as unknown[]).length });
}
