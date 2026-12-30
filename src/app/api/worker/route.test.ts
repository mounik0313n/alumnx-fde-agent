import { beforeEach, describe, expect, it, vi } from "vitest";

const handled: number[] = [];
vi.mock("@/server/worker/queue", () => ({ verifyQStash: async () => true }));
vi.mock("@/server/worker/handlers", () => ({ handleEvent: async (id: number) => { handled.push(id); return true; } }));

const call = async (body: string) => {
  const { POST } = await import("./route");
  return POST(new Request("https://x.test/api/worker", { method: "POST", body }));
};

describe("worker endpoint", () => {
  beforeEach(() => { handled.length = 0; });
  it("accepts the id as text, the way Postgres bigint arrives", async () => {
    expect((await call('{"eventId":"393"}')).status).toBe(200);
    expect(handled).toEqual([393]);
  });
  it("accepts a number", async () => {
    expect((await call('{"eventId":7}')).status).toBe(200);
  });
  it("rejects junk without calling the handler", async () => {
    for (const b of ['{"eventId":"1; drop table"}', '{"eventId":-1}', '{}', "not json"]) expect((await call(b)).status).toBe(400);
    expect(handled).toEqual([]);
  });
});
