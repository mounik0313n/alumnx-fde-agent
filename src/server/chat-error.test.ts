import { describe, expect, it } from "vitest";
import { chatErrorMessage } from "./chat-error";

describe("chatErrorMessage", () => {
  it("names the daily limit, even when the 429 is wrapped as a cause", () => {
    const daily = new Error('{"error":{"code":429,"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}}');
    expect(chatErrorMessage(new Error("find jobs failed", { cause: daily }))).toMatch(/today's AI limit/);
  });
  it("asks to retry in a minute for the per-minute limit", () => {
    expect(chatErrorMessage(new Error("429 RESOURCE_EXHAUSTED PerMinute"))).toMatch(/in a minute/);
  });
  it("stays generic for anything else", () => {
    expect(chatErrorMessage(new Error("boom"))).toMatch(/Something went wrong/);
  });
});
