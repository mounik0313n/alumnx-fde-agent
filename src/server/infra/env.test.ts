import { describe, expect, it } from "vitest";
import { checkEnv } from "./env";

const good = {
  GEMINI_API_KEY: "x".repeat(39), ALUMNX_MCP_URL: "https://example.com/mcp/abc",
  DATABASE_URL: "postgresql://u:p@h/db?sslmode=require", SESSION_SECRET: "s".repeat(64),
} as unknown as NodeJS.ProcessEnv;

describe("checkEnv", () => {
  it("accepts a complete config", () => expect(checkEnv(good).problems).toEqual([]));
  it("names missing secrets without printing values", () => {
    const r = checkEnv({ ...good, GEMINI_API_KEY: "", DATABASE_URL: "mysql://nope" });
    expect(r.problems.join(" ")).toMatch(/GEMINI_API_KEY/);
    expect(r.problems.join(" ")).toMatch(/DATABASE_URL/);
    expect(r.problems.join(" ")).not.toContain("mysql://nope");
  });
  it("warns (does not stop) on bad optional switches and budgets", () => {
    const r = checkEnv({ ...good, JOBS_ENABLED: "maybe", DAILY_BUDGET_USD: "-1" });
    expect(r.problems).toEqual([]);
    expect(r.warnings.length).toBe(2);
  });
  it("warns on a short session secret", () => expect(checkEnv({ ...good, SESSION_SECRET: "a".repeat(20) }).warnings.length).toBe(1));
});
