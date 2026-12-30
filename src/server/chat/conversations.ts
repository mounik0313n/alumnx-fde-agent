import { sql } from "@/server/infra/db";
import type { ChatMessage, ConversationSummary } from "@/server/types";

export async function listConversations(userId: string): Promise<ConversationSummary[]> {
  const rows = (await sql`
    select c.id, c.title, c.updated_at,
      (select count(*)::int from core.messages m where m.conversation_id = c.id) as messages,
      (select coalesce(sum(cost_usd), 0)::float from core.usage u where u.conversation_id = c.id) as cost
    from core.conversations c where c.user_id = ${userId} order by c.updated_at desc limit 100`) as
    { id: string; title: string; updated_at: string; messages: number; cost: number }[];
  return rows.map((r) => ({ id: r.id, title: r.title, updatedAt: new Date(r.updated_at).toISOString(), costUsd: r.cost, messages: r.messages }));
}

export async function getConversation(userId: string, id: string) {
  const [c] = (await sql`select id, title from core.conversations where id = ${id} and user_id = ${userId}`) as { id: string; title: string }[];
  if (!c) return null;
  const rows = (await sql`
    select m.id, m.role, m.content, m.category, m.citations, m.jobs, m.meta, m.created_at, f.rating
    from core.messages m left join core.feedback f on f.message_id = m.id
    where m.conversation_id = ${id} order by m.created_at`) as Record<string, unknown>[];
  const [t] = (await sql`select coalesce(sum(cost_usd), 0)::float as total from core.usage where conversation_id = ${id}`) as { total: number }[];
  const messages: ChatMessage[] = rows.map((r) => ({
    id: r.id as string, role: r.role as ChatMessage["role"], content: r.content as string,
    category: (r.category as string) ?? null, citations: (r.citations as ChatMessage["citations"]) ?? null,
    jobs: (r.jobs as ChatMessage["jobs"]) ?? null, meta: (r.meta as ChatMessage["meta"]) ?? {},
    feedback: (r.rating as ChatMessage["feedback"]) ?? null, createdAt: new Date(r.created_at as string).toISOString(),
  }));
  return { id: c.id, title: c.title, messages, totalCostUsd: t.total };
}
