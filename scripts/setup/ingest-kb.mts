// Chunks the KB, embeds every chunk and replaces kb.chunks. Run: npm run kb:ingest
import { chunkKb, loadKbText } from "../../src/server/kb/index";
import { embed } from "../../src/server/llm/gemini";
import { sql } from "../../src/server/infra/db";

const chunks = chunkKb(loadKbText());
console.log(`${chunks.length} chunks, ${chunks.reduce((s, c) => s + c.content.length, 0)} chars`);
const vectors: number[][] = [];
for (let i = 0; i < chunks.length; i += 50) {
  const batch = chunks.slice(i, i + 50);
  const r = await embed(batch.map((c) => `${c.section}\n${c.content}`), "RETRIEVAL_DOCUMENT");
  vectors.push(...r.vectors);
}
await sql`delete from kb.chunks`;
for (let i = 0; i < chunks.length; i++) {
  const c = chunks[i];
  await sql`insert into kb.chunks (id, section, content, embedding)
    values (${c.id}, ${c.section}, ${c.content}, ${`[${vectors[i].join(",")}]`}::vector)`;
}
const n = await sql`select count(*)::int as n from kb.chunks where embedding is not null`;
console.log("stored", n[0].n, "chunks with embeddings");
for (const c of chunks) console.log(c.id.padEnd(8), c.content.length.toString().padStart(5), c.section);
