import { describe, expect, it } from "vitest";
import { rankPool } from "../src/server/jobs/index";
import { loadCases, ndcg, RANKING_GATES, scoreOrder } from "./ranking-score";

describe("ndcg", () => {
  const labels = new Map([["a", 2], ["b", 1], ["c", 0]]);
  it("is 1 for the ideal order and lower for a worse one", () => {
    expect(ndcg(["a", "b", "c"], labels)).toBe(1);
    expect(ndcg(["c", "b", "a"], labels)).toBeLessThan(0.7);
  });
});

// Free and offline: the rules part of the ranking on real, labelled job pools. The model's share runs in `npm run eval:ranking -- --live`.
describe("ranking on labelled job pools (rules only)", () => {
  for (const c of loadCases()) {
    it(`${c.name}: beats the portal's own order and keeps poor fits out of the top 3`, async () => {
      const out = await rankPool(c.profile, c.jobs, {}, "", [], { rerank: false });
      const ours = scoreOrder(out.jobs.map((j) => j.id), c);
      const portal = scoreOrder(c.portalOrder, c);
      expect(ours.ndcg6).toBeGreaterThanOrEqual(RANKING_GATES.ndcg6);
      expect(ours.poorInTop3).toBe(RANKING_GATES.poorInTop3);
      expect(ours.ndcg6).toBeGreaterThan(portal.ndcg6);
    });
  }
});
