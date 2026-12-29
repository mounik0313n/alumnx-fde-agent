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
  it("allows numbers from the user's own message", () => {
    expect(checkGrounding("With 3 years you fit [s6-0].", ["s6-0"], kb, "I have 3 years").ok).toBe(true);
  });
});
