import { describe, expect, it } from "vitest";
import { cleanText, errorStatus, errorText, isQuota, isRetryable, isUnavailable } from "./errors";

// The shape of the real failure on 1 Jan: the relay's host answered 502 with an HTML page whose base64 font contains "429".
const page = `<!DOCTYPE html>\n<html lang="en"><head><title>502</title><style>@font-face{src:url("data:font/woff2;base64,AAKewAA429QAAKdf")}</style></head><body>Bad gateway</body></html>`;
const relay502 = new Error(JSON.stringify({ error: { message: page } }));

describe("model error reading", () => {
  it("reduces an HTML page to its title", () => {
    expect(cleanText(`upstream said ${page}`)).toBe("upstream said HTML page: 502");
    expect(cleanText("plain text stays")).toBe("plain text stays");
  });
  it("reads a relay 502 page as an outage, not a rate limit", () => {
    expect(errorStatus(relay502)).toBe(502);
    expect(isQuota(relay502)).toBe(false);
    expect(isUnavailable(relay502)).toBe(true);
    expect(isRetryable(relay502)).toBe(true);
    expect(errorText(relay502)).not.toMatch(/base64/);
  });
  it("still reads real rate limits", () => {
    expect(isQuota(Object.assign(new Error("Too many"), { status: 429 }))).toBe(true);
    expect(isQuota(new Error('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}'))).toBe(true);
    expect(isQuota(new Error("429 Monthly budget used up"))).toBe(true);
    expect(isQuota(new Error("find jobs failed", { cause: new Error("429 RESOURCE_EXHAUSTED") }))).toBe(true);
  });
  it("treats connection failures as outages and plain bugs as neither", () => {
    expect(isUnavailable(new TypeError("fetch failed"))).toBe(true);
    expect(isRetryable(new Error("Cannot read properties of undefined"))).toBe(false);
  });
});
