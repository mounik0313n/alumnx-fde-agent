import { describe, expect, it } from "vitest";
import { checkGrounding, extractFacts } from "./grounding";

const kb = new Map([
  ["s6-0", "The next cohort starts on 18 January 2027. The fee is ₹25,000 plus GST. Write to support@alumnx.com."],
  ["s3-1", "Placement support covers 90% of eligible learners after 12 weeks."],
]);

describe("extractFacts", () => {
  it("normalises dates written both ways", () => {
    expect(extractFacts("18 Jan")).toEqual(extractFacts("January 18th"));
  });
  it("normalises amounts", () => {
    expect([...extractFacts("₹25,000")]).toEqual([...extractFacts("25000 INR")]);
    expect(extractFacts("Rs 1.5 lakh").has("n:150000")).toBe(true);
  });
  it("reads counts with a unit, in digits or words", () => {
    expect(extractFacts("a live 6-week program").has("u:6-week")).toBe(true);
    expect(extractFacts("six weeks, live").has("u:6-week")).toBe(true);
    expect(extractFacts("about 4 to 5 hours a day").has("u:5-hour")).toBe(true);
    expect([...extractFacts("0-3 yrs")]).toEqual([...extractFacts("0 to 3 years")]);
    expect([...extractFacts("2 mos")]).toEqual([...extractFacts("two months")]);
  });
  it("ignores list numbering", () => {
    expect(extractFacts("1. Learn RAG\n2. Build agents").size).toBe(0);
  });
});

describe("checkGrounding", () => {
  it("passes a faithful answer", () => {
    const r = checkGrounding("It starts on January 18 and costs 25000 INR [s6-0].", ["s6-0"], kb);
    expect(r.ok).toBe(true);
  });
  it("fails a wrong fee", () => {
    const r = checkGrounding("The fee is ₹30,000 [s6-0].", ["s6-0"], kb);
    expect(r.ok).toBe(false);
    expect(r.missingFacts).toContain("n:30000");
  });
  it("fails a wrong date", () => {
    expect(checkGrounding("It starts on 19 Jan [s6-0].", ["s6-0"], kb).ok).toBe(false);
  });
  it("reports a citation that was not retrieved and does not trust its facts", () => {
    expect(checkGrounding("Yes [s9-9].", ["s9-9"], kb).badCitations).toEqual(["s9-9"]);
    expect(checkGrounding("It costs ₹25,000 [s9-9].", ["s9-9"], kb).ok).toBe(false);
  });
  it("fails a number taken from an uncited chunk", () => {
    expect(checkGrounding("90% get placed [s6-0].", ["s6-0"], kb).ok).toBe(false);
  });
  it("fails a wrong duration and passes the right one", () => {
    const k = new Map([["s3-0", "A live 6-week program. Limited to 5 leaders per cohort."]]);
    expect(checkGrounding("It runs for 8 weeks [s3-0].", ["s3-0"], k).ok).toBe(false);
    expect(checkGrounding("It is a six-week program for up to 5 leaders [s3-0].", ["s3-0"], k).ok).toBe(true);
  });
  it("allows numbers from the user's own message", () => {
    expect(checkGrounding("With 3 years you fit [s6-0].", ["s6-0"], kb, "I have 3 years").ok).toBe(true);
  });
});
