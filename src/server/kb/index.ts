import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sql } from "@/server/infra/db";
import { embed, type Usage, type UsageCtx } from "@/server/llm/gemini";

export const KB_FILE = join(process.cwd(), "knowledge-base", "alumnx-knowledge-base.txt");

export type Chunk = { id: string; section: string; content: string };
export type Hit = Chunk & { score: number; vecSim: number };

const HEADING = /^\t?(\d(?:\.\d)?)\.?\s{2,}(\S.{2,90})$/;

/**
 * One chunk per numbered section (1, 1.1, 3.1 ...), titled with its parent ("3.1 Our programs > AI FDE Accelerator").
 * A section over ~1,200 characters is split at line ends, never inside a line, and the next window repeats the
 * last line of the previous one (one line of overlap).
 */
export function chunkKb(text: string): Chunk[] {
  const lines = text.replace(/\r/g, "").split("\n");
  const start = lines.findIndex((l) => /^\t?1\.\s{2,}\S/.test(l)); // first real section, after the contents list
  const preamble = lines.slice(0, start).join("\n");
  const sections: { num: string; title: string; body: string[] }[] = [
    { num: "0", title: "Contact details", body: [preamble.split("Inside this document")[0] + "\n" + preamble.split("\n").slice(-3).join("\n")] },
  ];
  let parent = "";
  for (const line of lines.slice(start)) {
    const m = line.match(HEADING);
    if (m) {
      if (!m[1].includes(".")) parent = m[2].trim();
      const title = m[1].includes(".") ? `${parent} > ${m[2].trim()}` : m[2].trim();
      sections.push({ num: m[1], title: `${m[1]} ${title}`, body: [] });
    } else if (line.trim()) {
      sections.at(-1)!.body.push(line.replace(/\t/g, " ").trim());
    }
  }
  const chunks: Chunk[] = [];
  const seen = new Map<string, number>();
  for (const s of sections) {
    const n = seen.get(s.num) ?? 0;
    seen.set(s.num, n + 1);
    const key = n ? `${s.num}${String.fromCharCode(97 + n)}` : s.num; // repeated numbers get a, b...
    let buf = "";
    let part = 0;
    let last = "";
    const flush = (overlap: boolean) => {
      if (buf.trim()) chunks.push({ id: `s${key}-${part++}`, section: s.title, content: buf.trim() });
      buf = overlap ? `${last}\n` : "";
    };
    for (const line of s.body) {
      if (buf.length + line.length > 1200 && buf.length > 400) flush(true);
      buf += line + "\n";
      last = line;
    }
    flush(false);
  }
  return chunks;
}

export function loadKbText() {
  return readFileSync(KB_FILE, "utf8");
}

let chunkCache: Chunk[] | null = null;
export function kbChunks() {
  return (chunkCache ??= chunkKb(loadKbText()));
}

/** Hybrid search: vector + full-text, merged with reciprocal rank fusion. */
export async function searchKb(query: string, ctx: UsageCtx = {}, k = 6): Promise<{ hits: Hit[]; usage: Usage }> {
  const { vectors, usage } = await embed([query], "RETRIEVAL_QUERY", ctx);
  const v = `[${vectors[0].join(",")}]`;
  // Keyword side matches ANY word (websearch_to_tsquery alone requires every word, so a full question matched
  // nothing); stop words drop out and ts_rank_cd ranks chunks that hold more of the words higher.
  const anyWord = query.replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean).join(" or ");
  const rows = (await sql`
    with vec as (
      select id, 1 - (embedding <=> ${v}::vector) as sim,
             row_number() over (order by embedding <=> ${v}::vector) as r
      from kb.chunks order by embedding <=> ${v}::vector limit 20
    ), fts as (
      select id, row_number() over (order by ts_rank_cd(tsv, q) desc) as r
      from kb.chunks, websearch_to_tsquery('english', ${anyWord}) q
      where tsv @@ q order by ts_rank_cd(tsv, q) desc limit 20
    )
    select c.id, c.section, c.content,
           coalesce(1.0 / (60 + vec.r), 0) + coalesce(1.0 / (60 + fts.r), 0) as score,
           coalesce(vec.sim, 0) as vec_sim
    from kb.chunks c left join vec on vec.id = c.id left join fts on fts.id = c.id
    where vec.id is not null or fts.id is not null
    order by score desc limit ${k}`) as { id: string; section: string; content: string; score: number; vec_sim: number }[];
  return {
    hits: rows.map((r) => ({ id: r.id, section: r.section, content: r.content, score: Number(r.score), vecSim: Number(r.vec_sim) })),
    usage,
  };
}
