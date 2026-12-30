import { describe, expect, it } from "vitest";
import { blend, experienceFit, locationFit, normSkill, pickKeywords, skillOverlap } from "./rank";
import type { ResumeProfile } from "@/server/types";

describe("experienceFit", () => {
  it("is 1 inside the range and loses 0.25 per year outside", () => {
    expect(experienceFit(3, { minYears: 2, maxYears: 5 })).toBe(1);
    expect(experienceFit(0, { minYears: 2, maxYears: 5 })).toBe(0.5);
    expect(experienceFit(7, { minYears: 2, maxYears: 5 })).toBe(0.5);
    expect(experienceFit(0, { minYears: 7 })).toBe(0);
    expect(experienceFit(10, { minYears: 5 })).toBe(1);
    expect(experienceFit(2, {})).toBe(0.6);
  });
});

describe("skillOverlap", () => {
  it("normalises synonyms", () => {
    expect(normSkill("JS")).toBe("javascript");
    expect(normSkill("ML")).toBe("machine learning");
    const r = skillOverlap(["javascript", "ml", "react.js"], ["JS", "Machine Learning", "React", "Go"]);
    expect(r.score).toBe(0.75);
    expect(r.missing).toEqual(["Go"]);
  });
  it("is neutral when the job lists no skills", () => {
    expect(skillOverlap(["python"], [])).toMatchObject({ score: 0.5, known: false });
  });
});

describe("locationFit", () => {
  it("scores match, remote, unknown, mismatch", () => {
    expect(locationFit(["hyderabad"], { location: "Hyderabad, India | India" })).toBe(1);
    expect(locationFit(["pune"], { location: "Bengaluru, India", mode: "remote" })).toBe(1);
    expect(locationFit([], { location: "Bengaluru, India" })).toBe(0.5);
    expect(locationFit(["pune"], { location: "India" })).toBe(0.5);
    expect(locationFit(["pune"], { location: "Dubai, United Arab Emirates" })).toBe(0.2);
  });
});

describe("blend and keywords", () => {
  it("weights 0.4/0.3/0.2/0.1", () => {
    expect(blend(80, { skills: 0.5, experience: 1, location: 0.5, total: 0 })).toBe(32 + 15 + 20 + 5);
  });
  it("falls back to the rule total when the model score is missing", () => {
    expect(blend(null, { skills: 1, experience: 1, location: 1, total: 1 })).toBe(100);
  });
  it("picks 2 roles then skills", () => {
    const p = { roles: ["ai engineer", "ml engineer", "data scientist"], skills: ["python", "sql"] } as ResumeProfile;
    expect(pickKeywords(p)).toEqual(["ai engineer", "ml engineer", "python"]);
  });
});
