import { describe, expect, it } from "vitest";
import { assertAllowedTool, callTool, mergeJobs, parseExperience, parseJobsMarkdown } from "./mcp";
import { KEYWORD_SAMPLE, RESUME_SAMPLE } from "./fixtures";

describe("tool allowlist", () => {
  it("allows only the two search tools", () => {
    expect(() => assertAllowedTool("search_jobs_by_resume")).not.toThrow();
    expect(() => assertAllowedTool("search_jobs_by_keyword")).not.toThrow();
    for (const t of ["post_job", "match_jobs", "get_recent_jobs", "get_alumni_jobs", ""]) expect(() => assertAllowedTool(t)).toThrow();
  });
  it("callTool refuses post_job before any network use", async () => {
    await expect(callTool("post_job", {})).rejects.toThrow(/not allowed/);
  });
});

describe("parseExperience", () => {
  it.each([
    ["2-5 yrs", { minYears: 2, maxYears: 5 }], ["5+ yrs", { minYears: 5 }], ["Fresher", { minYears: 0, maxYears: 1 }],
    ["0-3 yrs", { minYears: 0, maxYears: 3 }], ["3 years", { minYears: 3, maxYears: 3 }], ["", {}],
  ])("%s", (s, want) => expect(parseExperience(s)).toEqual(want));
});

describe("parseJobsMarkdown", () => {
  it("parses resume search results with company and skills", () => {
    const jobs = parseJobsMarkdown(RESUME_SAMPLE, "resume");
    expect(jobs).toHaveLength(4);
    expect(jobs[0]).toMatchObject({ id: "57937cd2", title: "AI Engineer", company: "Orison InfoSystem", location: "India",
      experienceText: "2-5 yrs", minYears: 2, maxYears: 5, url: "https://alumnx.com/jobs/57937cd2" });
    expect(jobs[0].skills).toEqual(["python", "machine learning", "llm apis", "rag", "vector databases"]);
    expect(jobs[1].location).toBe("Hyderabad, India | India");
    expect(jobs[3].company).toBe("Kutlerri.ai");
  });
  it("parses keyword results with multi-location and mode, and drops non-alumnx links", () => {
    const jobs = parseJobsMarkdown(KEYWORD_SAMPLE, "kw:python");
    expect(jobs.map((j) => j.id)).toEqual(["aa5fb1b9", "28d7fca5", "db5d083d", "57937cd2"]);
    expect(jobs[1]).toMatchObject({ location: "Delhi, India | Bengaluru, India", mode: "office", minYears: 0, maxYears: 1, company: "" });
    expect(jobs[0].skills).toEqual([]);
  });
  it("returns nothing for empty or unexpected text", () => {
    expect(parseJobsMarkdown("No jobs found.", "x")).toEqual([]);
  });
});

describe("mergeJobs", () => {
  it("dedupes by id and keeps the richest fields", () => {
    const merged = mergeJobs([parseJobsMarkdown(KEYWORD_SAMPLE, "kw"), parseJobsMarkdown(RESUME_SAMPLE, "resume")]);
    expect(merged).toHaveLength(6);
    const ai = merged.find((j) => j.id === "57937cd2")!;
    expect(ai).toMatchObject({ company: "Orison InfoSystem", mode: "remote" });
    expect(ai.skills).toContain("rag");
    expect(ai.sources.sort()).toEqual(["kw", "resume"]);
  });
});
