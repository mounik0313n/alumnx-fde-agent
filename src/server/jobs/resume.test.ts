import { describe, expect, it, vi } from "vitest";
vi.mock("@/server/llm/gemini", () => ({ generate: vi.fn(), models: { chat: () => "m" } }));
import { detectKind, extractResumeText, normaliseProfile, stripContactDetails } from "./resume";
import { UserFacingError } from "@/server/types";

describe("stripContactDetails", () => {
  it("removes emails, phones, profile links and addresses", () => {
    const t = `Riya Sample | riya.sample@example.com | +91 98765 43210 | 098765-43210 | (555) 123-4567 | +1-555-123-4567
linkedin.com/in/riya-sample  https://github.com/riyasample  www.linkedin.com/in/x
Flat 4B, Green Residency, Kondapur
221B Baker Street, London
Hyderabad 500081
B.Tech 2019-2023, Python 3.11, 5 years`;
    const out = stripContactDetails(t);
    for (const bad of ["riya.sample@", "98765", "43210", "555", "linkedin.com", "github.com", "Baker Street", "Green Residency", "500081"])
      expect(out).not.toContain(bad);
    expect(out).toContain("2019-2023");
    expect(out).toContain("Python 3.11");
    expect(out).toContain("Riya Sample");
  });
});

describe("detectKind / extractResumeText", () => {
  it("detects by magic bytes", () => {
    expect(detectKind(new TextEncoder().encode("%PDF-1.7"), "a.pdf")).toBe("pdf");
    expect(detectKind(new Uint8Array([0x50, 0x4b, 3, 4]), "a.docx")).toBe("docx");
    expect(detectKind(new Uint8Array([0x50, 0x4b, 3, 4]), "a.zip")).toBeNull();
    expect(detectKind(new TextEncoder().encode("hello"), "a.pdf")).toBeNull();
  });
  it("rejects wrong types and big files with friendly errors", async () => {
    await expect(extractResumeText(new File(["hello world"], "a.txt"))).rejects.toBeInstanceOf(UserFacingError);
    const big = new File([new Uint8Array(4 * 1024 * 1024 + 1)], "a.pdf");
    await expect(extractResumeText(big)).rejects.toThrow(/4 MB/);
  });
});

describe("normaliseProfile", () => {
  it("lower-cases and dedupes skills, clamps years", () => {
    const p = normaliseProfile({ skills: ["Python", "python ", "SQL"], roles: ["AI Engineer"], yearsExperience: -2 });
    expect(p.skills).toEqual(["python", "sql"]);
    expect(p.roles).toEqual(["ai engineer"]);
    expect(p.yearsExperience).toBe(0);
  });
  it("marks missing years as unknown (-1), not fresher", () => {
    expect(normaliseProfile({ skills: [] }).yearsExperience).toBe(-1);
    expect(normaliseProfile({ yearsExperience: "lots" as unknown as number }).yearsExperience).toBe(-1);
  });
});
