import { afterEach, describe, expect, it, vi } from "vitest";

// Redis cache round trip with an in-memory stand-in for the Upstash client (same get/set semantics:
// it parses JSON-looking strings, which is why values are wrapped).
const store = new Map<string, string>();
vi.mock("./redis", () => ({
  redis: () => ({
    get: async (k: string) => { const v = store.get(k); if (v === undefined) return null; try { return JSON.parse(v); } catch { return v; } },
    set: async (k: string, v: unknown) => { store.set(k, typeof v === "string" ? v : JSON.stringify(v)); return "OK"; },
  }),
}));
vi.mock("./db", () => ({ sql: () => { throw new Error("Postgres must not be used when Redis is on"); } }));

describe("cached (Redis)", () => {
  afterEach(() => store.clear());
  it("returns JSON text exactly as stored (MCP results are JSON strings)", async () => {
    const { cached } = await import("./cache");
    const text = '{"jobs":[{"title":"AI Engineer"}]}';
    const fn = vi.fn(async () => text);
    expect(await cached("k1", 60, fn)).toEqual({ value: text, hit: false });
    await new Promise((r) => setTimeout(r, 0));
    const again = await cached("k1", 60, fn);
    expect(again).toEqual({ value: text, hit: true });
    expect(typeof again.value).toBe("string");
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it("round-trips objects", async () => {
    const { cached } = await import("./cache");
    const obj = { skills: ["python"], years: 3 };
    await cached("k2", 60, async () => obj);
    await new Promise((r) => setTimeout(r, 0));
    expect((await cached("k2", 60, async () => ({}))).value).toEqual(obj);
  });
});
