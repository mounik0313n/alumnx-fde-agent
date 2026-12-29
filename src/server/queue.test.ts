import { createHash } from "node:crypto";
import { SignJWT } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const KEY = "sig_test_current_key_0123456789", NEXT = "sig_test_next_key_0123456789";
const URL_ = "https://example.vercel.app/api/worker";

// A QStash signature: an HS256 JWT over the destination URL and the SHA-256 of the body.
async function sign(body: string, key = KEY) {
  const hash = createHash("sha256").update(body).digest("base64url");
  return new SignJWT({ body: hash }).setProtectedHeader({ alg: "HS256", typ: "JWT" }).setIssuer("Upstash")
    .setSubject(URL_).setIssuedAt().setNotBefore("0s").setExpirationTime("5m").setJti("t1")
    .sign(new TextEncoder().encode(key));
}

describe("QStash worker security", () => {
  beforeEach(() => { vi.resetModules(); vi.stubEnv("QSTASH_CURRENT_SIGNING_KEY", KEY); vi.stubEnv("QSTASH_NEXT_SIGNING_KEY", NEXT); });
  afterEach(() => vi.unstubAllEnvs());
  const req = (sig?: string) => new Request(URL_, { method: "POST", headers: sig ? { "upstash-signature": sig } : {} });

  it("accepts a genuine signature", async () => {
    const { verifyQStash } = await import("./queue");
    const body = JSON.stringify({ eventId: 7 });
    expect(await verifyQStash(req(await sign(body)), body)).toBe(true);
  });
  it("accepts the next key during rotation", async () => {
    const { verifyQStash } = await import("./queue");
    const body = "{}";
    expect(await verifyQStash(req(await sign(body, NEXT)), body)).toBe(true);
  });
  it("rejects no signature, a wrong key and a changed body", async () => {
    const { verifyQStash } = await import("./queue");
    const body = JSON.stringify({ eventId: 7 });
    expect(await verifyQStash(req(), body)).toBe(false);
    expect(await verifyQStash(req(await sign(body, "attacker_key_0123456789")), body)).toBe(false);
    expect(await verifyQStash(req(await sign(body)), JSON.stringify({ eventId: 8 }))).toBe(false);
  });
  it("rejects everything when the signing keys are not set", async () => {
    vi.stubEnv("QSTASH_CURRENT_SIGNING_KEY", ""); vi.stubEnv("QSTASH_NEXT_SIGNING_KEY", "");
    const { verifyQStash } = await import("./queue");
    expect(await verifyQStash(req(await sign("{}")), "{}")).toBe(false);
  });
});

describe("worker URL", () => {
  beforeEach(() => vi.resetModules());
  afterEach(() => vi.unstubAllEnvs());
  it("uses the production domain on Vercel and never localhost", async () => {
    vi.stubEnv("WORKER_BASE_URL", ""); vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "app.vercel.app");
    expect((await import("./queue")).workerBase()).toBe("https://app.vercel.app");
    vi.resetModules(); vi.stubEnv("WORKER_BASE_URL", "http://localhost:3000");
    expect((await import("./queue")).workerBase()).toBeNull();
  });
  it("is off without a token, so delivery stays in-process", async () => {
    vi.stubEnv("QSTASH_TOKEN", "");
    const q = await import("./queue");
    expect(q.queueEnabled()).toBe(false);
    expect(await q.publishEvents([1, 2])).toEqual([1, 2]);
  });
});
