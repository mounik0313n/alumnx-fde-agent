// Ranking quality against hand-labelled job pools (evals/cases/ranking). Shared by the CI test and the CLI.
import { readFileSync, readdirSync } from "node:fs";
import type { RawJob } from "../src/server/jobs/mcp";
import type { ResumeProfile } from "../src/server/types";

export type LabelledJob = RawJob & { label: 0 | 1 | 2 };
export type RankingCase = { name: string; profile: ResumeProfile; portalOrder: string[]; jobs: LabelledJob[] };

export function loadCases(dir = "evals/cases/ranking"): RankingCase[] {
  return readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => ({ name: f.replace(".json", ""), ...JSON.parse(readFileSync(`${dir}/${f}`, "utf8")) }));
}

/** NDCG@k: 1 means the k jobs shown are the best k in the pool, in the best order. Gains 2^label - 1. */
export function ndcg(order: string[], labels: Map<string, number>, k = 6): number {
  const gain = (l: number) => 2 ** l - 1;
  const dcg = (ls: number[]) => ls.slice(0, k).reduce((s, l, i) => s + gain(l) / Math.log2(i + 2), 0);
  const ideal = dcg([...labels.values()].sort((a, b) => b - a));
  return ideal ? dcg(order.map((id) => labels.get(id) ?? 0)) / ideal : 1;
}

export type OrderScore = { ndcg6: number; strongInTop6: number; poorInTop3: number; top6: string[] };

export function scoreOrder(order: string[], c: RankingCase): OrderScore {
  const labels = new Map(c.jobs.map((j) => [j.id, j.label]));
  const top6 = order.slice(0, 6);
  return {
    ndcg6: Math.round(ndcg(order, labels) * 1000) / 1000,
    strongInTop6: top6.filter((id) => labels.get(id) === 2).length,
    poorInTop3: top6.slice(0, 3).filter((id) => labels.get(id) === 0).length,
    top6,
  };
}

/** Pass marks for our ranking (rules alone, and with the model). */
export const RANKING_GATES = { ndcg6: 0.75, poorInTop3: 0 };
