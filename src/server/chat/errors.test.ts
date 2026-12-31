import { describe, expect, it } from "vitest";
import { chatErrorMessage } from "./errors";

describe("chatErrorMessage", () => {
  it("names the daily limit, even when the 429 is wrapped as a cause", () => {
    const daily = new Error('{"error":{"code":429,"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}}');
    expect(chatErrorMessage(new Error("find jobs failed", { cause: daily }))).toMatch(/today's AI limit/);
  });
  it("asks to retry in a minute for the per-minute limit", () => {
    expect(chatErrorMessage(new Error("429 RESOURCE_EXHAUSTED PerMinute"))).toMatch(/in a minute/);
  });
  it("names the monthly budget when the Alumnx relay says it is used up", () => {
    expect(chatErrorMessage(new Error("429 Monthly budget used up"))).toMatch(/this month's AI budget/);
  });
  it("says the AI service didn't respond when the relay is down, even if its error page contains 429", () => {
    const page = '<!DOCTYPE html><html><head><title>502</title><style>src:url("data:font/woff2;base64,AA429BB")</style></head></html>';
    expect(chatErrorMessage(new Error(JSON.stringify({ error: { message: page } })))).toMatch(/didn't respond/);
  });
  it("stays generic for anything else", () => {
    expect(chatErrorMessage(new Error("boom"))).toMatch(/Something went wrong/);
  });
});
