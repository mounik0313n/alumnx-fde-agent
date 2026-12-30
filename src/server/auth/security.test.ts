import { describe, expect, it } from "vitest";
import { hashIp, hashPassword, sameOrigin, verifyPassword } from "./security";

describe("security", () => {
  it("hashes passwords with a random salt and verifies them", () => {
    const a = hashPassword("correct horse"), b = hashPassword("correct horse");
    expect(a).not.toBe(b);
    expect(a.startsWith("scrypt$16384$8$1$")).toBe(true);
    expect(verifyPassword("correct horse", a)).toBe(true);
    expect(verifyPassword("wrong", a)).toBe(false);
    expect(verifyPassword("x", "garbage")).toBe(false);
  });
  it("hashes IPs without exposing them", () => {
    expect(hashIp("1.2.3.4")).not.toContain("1.2.3.4");
    expect(hashIp("1.2.3.4")).toBe(hashIp("1.2.3.4"));
  });
  it("rejects cross-site posts", () => {
    const req = (origin: string | null, host = "app.example.com") =>
      new Request("https://app.example.com/api/chat", { method: "POST", headers: { host, ...(origin ? { origin } : {}) } });
    expect(sameOrigin(req("https://app.example.com"))).toBe(true);
    expect(sameOrigin(req("https://evil.example.net"))).toBe(false);
    expect(sameOrigin(req("not a url"))).toBe(false);
  });
});
