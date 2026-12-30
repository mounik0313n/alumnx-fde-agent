import { describe, expect, it, vi } from "vitest";
vi.mock("@/server/llm/gemini", () => ({
  generate: vi.fn(async () => ({ data: { jobs: [{ id: "57937cd2", fit: 90, why: "Strong match.", missingSkills: [] }] },
    usage: { stage: "job_rerank", model: "m", inputTokens: 1, outputTokens: 1, thinkingTokens: 0, costUsd: 0.001, latencyMs: 5, ok: true } })),
  models: { chat: () => "c", reasoning: () => "m" },
}));
const search = vi.hoisted(() => ({ fail: false }));
vi.mock("./mcp", async (orig) => {
  const real = await orig<typeof import("./mcp")>();
  const { RESUME_SAMPLE, KEYWORD_SAMPLE } = await import("./fixtures");
  return {
    ...real,
    searchByResume: vi.fn(async () => { if (search.fail) throw new Error("down"); return real.parseJobsMarkdown(RESUME_SAMPLE, "resume"); }),
    searchByKeyword: vi.fn(async (k: string) => { if (search.fail) throw new Error("down"); return real.parseJobsMarkdown(KEYWORD_SAMPLE, `kw:${k}`); }),
  };
});
import { findJobs } from "./index";
import type { ResumeProfile } from "@/server/types";

const profile: ResumeProfile = { headline: "AI engineer", yearsExperience: 3, skills: ["python", "rag", "sql"], roles: ["ai engineer"],
  locations: ["hyderabad"], education: [], summary: "" };

describe("findJobs", () => {
  it("dedupes, blends and keeps at most 6 alumnx jobs", async () => {
    const r = await findJobs(profile, "x".repeat(300));
    expect(r.jobs.length).toBe(6);
    expect(new Set(r.jobs.map((j) => j.id)).size).toBe(6);
    expect(r.jobs.every((j) => j.url.startsWith("https://alumnx.com/"))).toBe(true);
    expect(r.jobs[0].id).toBe("57937cd2");
    expect(r.usages).toHaveLength(1);
    for (const j of r.jobs) expect(j.stretch).toBe(j.score < 45);
  });
  it("returns an empty list with a note when the portal is down", async () => {
    search.fail = true;
    const r = await findJobs(profile, "x".repeat(300));
    search.fail = false;
    expect(r).toMatchObject({ jobs: [], note: "The jobs portal isn't responding right now" });
  });
});
