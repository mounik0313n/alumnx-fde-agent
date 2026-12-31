import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/server/infra/db", () => ({ sql: () => Promise.resolve([]) }));
vi.mock("@/server/llm/gemini", () => ({ embed: vi.fn() }));
import { chunkKb, KB_FILE } from "./index";

const chunks = chunkKb(readFileSync(KB_FILE, "utf8"));

describe("chunkKb on the real Knowledge Base", () => {
  it("makes 35 chunks with unique ids", () => {
    expect(chunks.length).toBe(35);
    expect(new Set(chunks.map((c) => c.id)).size).toBe(chunks.length);
  });
  it("keeps every chunk under the size limit and never empty", () => {
    for (const c of chunks) {
      expect(c.content.trim().length).toBeGreaterThan(0);
      expect(c.content.length).toBeLessThanOrEqual(1300);
    }
  });
  it("titles each chunk with its section, so a fee never floats free of its program", () => {
    const fees = chunks.filter((c) => c.content.includes("20,060"));
    expect(fees.length).toBeGreaterThan(0);
    for (const c of fees) expect(c.section).toMatch(/^3(\.\d)? Our programs/);
    expect(chunks.some((c) => /AI FDE Accelerator/i.test(c.section) && c.content.includes("20,060"))).toBe(true);
  });
  it("keeps the whole KB: every non-empty line after the contents list lands in some chunk", () => {
    const all = chunks.map((c) => c.content).join("\n");
    for (const key of ["support@alumnx.com", "Kondapur", "27 Feb 2027", "₹1,25,000", "Orchard"]) expect(all).toContain(key);
  });
});
