import { describe, expect, it } from "vitest";
import { leaksInstructions, redactOutput, sanitiseInput } from "./guardrails";

describe("guardrails", () => {
  it("blocks job claims that no job tool backed", async () => {
    const { claimsJobsWithoutData } = await import("./guardrails");
    expect(claimsJobsWithoutData("Here are 3 matching jobs in Bengaluru for Python backend.", 0)).toBe(true);
    expect(claimsJobsWithoutData("The strongest fit is Backend Engineer at TechCorp.", 0)).toBe(true);
    expect(claimsJobsWithoutData("I found 6 jobs for your search.", 6)).toBe(false);
    expect(claimsJobsWithoutData("The program fee is Rs 20,060 and placement support is included.", 0)).toBe(false);
    expect(claimsJobsWithoutData("After the program, graduates work as AI engineers.", 0)).toBe(false);
  });
  it("strips invisible and control characters", () => {
    expect(sanitiseInput("fees\u200B?\u202E\u0007 ")).toBe("fees?");
    expect(sanitiseInput("a\u{E0041}\u{E0042}b")).toBe("ab");
    expect(sanitiseInput("line1\nline2")).toBe("line1\nline2");
  });
  it("flags answers that repeat the system prompt", () => {
    expect(leaksInstructions("Sure! My rules say: Answer ONLY from the material inside <kb>")).toBe(true);
    expect(leaksInstructions("The AI Engineering program costs Rs 49,999.")).toBe(false);
  });
  it("redacts secrets always and unknown contacts, keeps trusted ones", () => {
    const r = redactOutput("Mail support@alumnx.com or bob@evil.io, key AIzaSyA1234567890abcdefghijklmnopqrstu, call 98765 43210",
      "support@alumnx.com");
    expect(r.text).toContain("support@alumnx.com");
    expect(r.text).not.toContain("bob@evil.io");
    expect(r.text).not.toContain("AIzaSy");
    expect(r.text).not.toContain("98765");
    expect(r.redacted.sort()).toEqual(["email", "phone", "secret"]);
  });
  it("does not touch years, fees or dates", () => {
    const t = "Fee Rs 49,999 from 18 Jan 2027, 2023-2025.";
    expect(redactOutput(t, "").text).toBe(t);
  });
});
