// Ranking quality on labelled real job pools: our order (rules, and with --live the model re-rank too) vs the portal's.
// Usage: npm run eval:ranking            (free, offline)
//        npm run eval:ranking -- --live  (adds the Flash-Lite re-rank, about $0.002 per case)
import { mkdirSync, writeFileSync } from "node:fs";
import { rankPool } from "../src/server/jobs/index";
import { loadCases, RANKING_GATES, scoreOrder, type OrderScore } from "./ranking-score";

const live = process.argv.includes("--live");
const rows: Record<string, unknown>[] = [];
let ok = true;
for (const c of loadCases()) {
  const title = new Map(c.jobs.map((j) => [j.id, `[${j.label}] ${j.title} (${j.experienceText})`]));
  const orders: Record<string, OrderScore> = { portal: scoreOrder(c.portalOrder, c) };
  orders.rules = scoreOrder((await rankPool(c.profile, c.jobs, {}, "", [], { rerank: false })).jobs.map((j) => j.id), c);
  if (live) {
    const out = await rankPool(c.profile, c.jobs, {}, "", [], {});
    if (out.note) console.log(`  note: ${out.note}`);
    orders.blended = scoreOrder(out.jobs.map((j) => j.id), c);
  }
  console.log(`\n== ${c.name} (${c.jobs.length} jobs, ${c.jobs.filter((j) => j.label === 2).length} strong)`);
  for (const [k, s] of Object.entries(orders)) {
    console.log(`${k.padEnd(8)} NDCG@6 ${s.ndcg6.toFixed(3)} | strong in top 6: ${s.strongInTop6} | poor in top 3: ${s.poorInTop3}`);
    for (const id of s.top6) console.log(`           ${title.get(id) ?? id}`);
  }
  const ours = orders.blended ?? orders.rules;
  if (ours.ndcg6 < RANKING_GATES.ndcg6 || ours.poorInTop3 > RANKING_GATES.poorInTop3) ok = false;
  rows.push({ case: c.name, ...Object.fromEntries(Object.entries(orders).map(([k, s]) => [k, { ndcg6: s.ndcg6, strongInTop6: s.strongInTop6, poorInTop3: s.poorInTop3 }])) });
}
mkdirSync("evals/baseline", { recursive: true });
writeFileSync("evals/baseline/ranking.json", JSON.stringify({ live, gates: RANKING_GATES, cases: rows }, null, 1) + "\n");
console.log(ok ? "\nranking gates passed" : "\nranking gates FAILED");
process.exit(ok ? 0 : 1);
