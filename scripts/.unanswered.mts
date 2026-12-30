import { neon } from "@neondatabase/serverless";
const sql = neon(process.env.DATABASE_URL!);
const ids = ((await sql`select c.id from core.conversations c where not exists
  (select 1 from core.messages m where m.conversation_id = c.id and m.role = 'assistant')`) as { id: string }[]).map((r) => r.id);
console.log("conversations with no answer:", ids.length);
if (ids.length) {
  await sql.transaction([
    sql`insert into archive.conversations_20261230 select * from core.conversations where id = any(${ids})`,
    sql`insert into archive.messages_20261230 select * from core.messages where conversation_id = any(${ids})`,
    sql`insert into archive.events_20261230 select * from raw.events where payload->>'conversationId' = any(${ids})`,
    sql`delete from raw.events where payload->>'conversationId' = any(${ids})`,
    sql`delete from core.conversations where id = any(${ids})`,
  ]);
}
const [x] = (await sql`select (select count(*) from core.conversations)::int convs, (select count(*) from core.messages)::int msgs,
  (select count(*) from core.feedback)::int fb, (select coalesce(sum(cost_usd),0)::float cost from core.usage)`) as Record<string, number>[];
console.log("live now:", JSON.stringify(x));
