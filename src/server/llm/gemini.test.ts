import { afterEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ success: true, calls: 0, throws: false }));
vi.mock("@/server/infra/redis", () => ({
  limiter: () => ({
    blockUntilReady: async () => { h.calls++; if (h.throws) throw new Error("redis down"); return { success: h.success }; },
    limit: async () => { h.calls++; return { success: h.success }; },
  }),
  redis: () => null,
}));
vi.mock("@/server/infra/db", () => ({ sql: () => Promise.resolve([]) }));
import { relaySlot } from "./gemini";

afterEach(() => { h.success = true; h.calls = 0; h.throws = false; delete process.env.GEMINI_RPM; });

describe("relaySlot (app-wide model calls per minute)", () => {
  it("is off without GEMINI_RPM", async () => {
    await relaySlot();
    expect(h.calls).toBe(0);
  });
  it("waits for a shared slot when GEMINI_RPM is set", async () => {
    process.env.GEMINI_RPM = "30";
    await relaySlot();
    expect(h.calls).toBe(1);
  });
  it("fails like a 429 when no slot frees up, so the user gets the busy message", async () => {
    process.env.GEMINI_RPM = "30";
    h.success = false;
    await expect(relaySlot()).rejects.toMatchObject({ status: 429 });
  });
  it("with no wait (background work), fails at once when no slot is free", async () => {
    process.env.GEMINI_RPM = "30";
    h.success = false;
    await expect(relaySlot(0)).rejects.toMatchObject({ status: 429 });
  });
  it("never blocks the call when Redis is down", async () => {
    process.env.GEMINI_RPM = "30";
    h.throws = true;
    await expect(relaySlot()).resolves.toBeUndefined();
  });
});
