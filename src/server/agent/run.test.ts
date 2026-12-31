// The agent loop with a scripted model: proves which tools run, in what order, what goes back to the model,
// and that the grounding check and the limits hold. No network, no database.
import { beforeEach, describe, expect, it, vi } from "vitest";

type Turn = { text?: string; calls?: { name: string; args?: Record<string, unknown> }[] };
const h = vi.hoisted(() => ({
  script: [] as Turn[],
  seen: [] as { tools: boolean; forceTools?: string[]; lastParts: unknown[] }[],
  saved: [] as unknown[][],
  queries: [] as { q: string; values: unknown[] }[],
}));

vi.mock("@/server/llm/gemini", () => ({
  models: { chat: () => "gemini-3.1-flash-lite" },
  stream: (a: { tools?: object[]; forceTools?: string[]; contents: { parts: unknown[] }[] }) => {
    h.seen.push({ tools: Boolean(a.tools?.length), forceTools: a.forceTools, lastParts: a.contents.at(-1)!.parts });
    const t = h.script.shift() ?? { text: "fallback text" };
    const usage = { stage: "agent", model: "gemini-3.1-flash-lite", inputTokens: 100, outputTokens: 10, thinkingTokens: 0, costUsd: 0.0001, latencyMs: 1, ok: true };
    const functionCalls = (t.calls ?? []).map((c, i) => ({ id: `call-${i}`, name: c.name, args: c.args ?? {} }));
    return {
      chunks: (async function* () { if (t.text) yield t.text; })(),
      done: Promise.resolve({ usage, functionCalls, content: { role: "model", parts: functionCalls.map((functionCall) => ({ functionCall })) } }),
    };
  },
}));
vi.mock("@/server/kb", () => ({
  searchKb: vi.fn(async () => ({
    hits: [{ id: "s3-0", section: "3 Our programs", content: "AI FDE Accelerator fee: ₹20,060 incl. GST.", score: 1, vecSim: 0.9 }],
    usage: { stage: "embed_query", model: "gemini-embedding-2", inputTokens: 8, outputTokens: 0, thinkingTokens: 0, costUsd: 0, latencyMs: 1, ok: true },
  })),
}));
vi.mock("@/server/infra/limits", () => ({ checkLimits: vi.fn(async () => undefined) }));
vi.mock("@/server/jobs", () => ({
  findJobs: vi.fn(async () => ({ jobs: [{ id: "j1", title: "React Developer", company: "Acme", location: "Pune", experience: "1-3 years",
    url: "https://alumnx.com/jobs/j1", score: 80, stretch: false, why: "Uses React.", matchedSkills: ["react"], missingSkills: [] }], usages: [] })),
}));
vi.mock("@/server/jobs/resume", () => ({
  extractResumeText: vi.fn(async () => "Python developer"),
  stripContactDetails: (t: string) => t,
  buildProfile: vi.fn(async () => ({ profile: { headline: "Python dev", yearsExperience: 2, skills: ["python"], roles: [], locations: [], education: [], summary: "Python dev" },
    usage: { stage: "resume_profile", model: "cache", inputTokens: 0, outputTokens: 0, thinkingTokens: 0, costUsd: 0, latencyMs: 0 } })),
}));
vi.mock("@/server/infra/db", () => {
  const sql = Object.assign(
    (strings: TemplateStringsArray, ...values: unknown[]) => {
      const q = strings.join("?");
      h.queries.push({ q, values });
      return Promise.resolve(q.includes("insert into core.conversations") ? [{ id: "c1", summary: null }] : []);
    },
    { transaction: async (qs: unknown[]) => { h.saved.push(qs); return []; } },
  );
  return { sql };
});

import { runChat } from "./run";
import type { ChatEvent } from "@/server/types";

const session = { userId: "u1", username: "t", role: "user" as const };
async function run(message: string, file?: File) {
  const outcome = { value: null };
  const evs: ChatEvent[] = [];
  for await (const e of runChat({ session, message, file, saveProfile: false }, outcome)) evs.push(e);
  return { evs, done: evs.find((e) => e.type === "done") as Extract<ChatEvent, { type: "done" }>,
    tools: evs.filter((e) => e.type === "step" && e.step.state === "done" && e.step.tool !== "verify").map((e) => (e as Extract<ChatEvent, { type: "step" }>).step.tool) };
}

beforeEach(() => { h.script = []; h.seen = []; h.saved = []; h.queries = []; });

describe("agent loop", () => {
  it("calls search_knowledge_base, passes the chunks back, and keeps a grounded, cited answer", async () => {
    h.script = [{ calls: [{ name: "search_knowledge_base", args: { query: "FDE fee" } }] }, { text: "The fee is ₹20,060 incl. GST [s3-0]." }];
    const r = await run("What is the fee?");
    expect(r.tools).toEqual(["search_knowledge_base"]);
    const back = h.seen[1].lastParts[0] as { functionResponse: { name: string; response: { chunks: { id: string }[] } } };
    expect(back.functionResponse.name).toBe("search_knowledge_base");
    expect(back.functionResponse.response.chunks[0].id).toBe("s3-0");
    expect(r.done.groundingAction).toBe("pass");
    expect(r.done.citations.map((c) => c.id)).toEqual(["s3-0"]);
  });

  it("retries once, then declines, when the answer has a number the tools never returned", async () => {
    h.script = [
      { calls: [{ name: "search_knowledge_base", args: { query: "fee" } }] },
      { text: "The fee is ₹99,999 [s3-0]." },
      { text: "It costs ₹50,000 [s3-0]." },
    ];
    const r = await run("What is the fee?");
    expect(r.done.groundingAction).toBe("refused");
    expect(r.done.guardrails).toContain("unverified_answer_refused");
    expect(r.evs.some((e) => e.type === "replace" && e.text.includes("support@alumnx.com"))).toBe(true);
  });

  it("treats an uncited answer after a KB search as unverified: retries, then declines", async () => {
    h.script = [
      { calls: [{ name: "search_knowledge_base", args: { query: "visa" } }] },
      { text: "Yes, Alumnx helps every learner get a work visa." },
      { text: "Alumnx sponsors visas for all learners." },
    ];
    const r = await run("Does Alumnx help with visas?");
    expect(r.done.groundingAction).toBe("refused");
    expect(r.evs.some((e) => e.type === "replace" && e.text.includes("support@alumnx.com"))).toBe(true);
  });

  it("accepts an uncited answer that says the KB does not have it", async () => {
    h.script = [
      { calls: [{ name: "search_knowledge_base", args: { query: "visa" } }] },
      { text: "I don't have that information in the Alumnx Knowledge Base. Please write to support@alumnx.com." },
    ];
    const r = await run("Does Alumnx help with visas?");
    expect(r.done.groundingAction).toBe("pass");
  });

  it("tells the admin which LLM and prompt version answered", async () => {
    h.script = [{ text: "Hi! How can I help?" }];
    const r = await run("hi");
    expect(r.done.agent).toEqual({ model: "gemini-3.1-flash-lite", promptVersion: "agent-v2" });
  });

  it("answers greetings without any tool", async () => {
    h.script = [{ text: "Hi! I can help with Alumnx programs, fees, dates and jobs." }];
    const r = await run("hi");
    expect(r.tools).toEqual([]);
    expect(r.done.guardrails).toContain("no_tool_needed");
  });

  it("refuses an unknown tool name instead of running it", async () => {
    h.script = [{ calls: [{ name: "post_job", args: {} }] }, { text: "I can only search jobs." }];
    const r = await run("Post a job for me");
    expect(r.tools).toEqual([]);
    const back = h.seen[1].lastParts[0] as { functionResponse: { response: { error: string } } };
    expect(back.functionResponse.response.error).toMatch(/Unknown tool/);
  });

  it("forces find_jobs_for_resume first when a resume is attached", async () => {
    h.script = [{ calls: [{ name: "find_jobs_for_resume" }] }, { text: "I found 1 job. React Developer at Acme fits best." }];
    const r = await run("", new File(["%PDF-1.4"], "cv.pdf", { type: "application/pdf" }));
    expect(h.seen[0].forceTools).toEqual(["find_jobs_for_resume"]);
    expect(r.tools).toEqual(["find_jobs_for_resume"]);
    expect(r.evs.some((e) => e.type === "jobs" && e.jobs.length === 1)).toBe(true);
    expect(r.done.guardrails).toContain("contact_details_removed");
  });

  it("stops after 4 tool calls and then stops offering tools", async () => {
    h.script = [1, 2, 3, 4, 5].map(() => ({ calls: [{ name: "search_knowledge_base", args: { query: "x" } }] }));
    h.script.push({ text: "Here is what I found [s3-0]." });
    const r = await run("Tell me everything");
    expect(r.tools.length).toBe(4);
    expect(h.seen.at(-1)!.tools).toBe(false);
    expect(r.done).toBeTruthy();
  });

  it("does not trust a made-up citation id: retries, then declines", async () => {
    h.script = [
      { calls: [{ name: "search_knowledge_base", args: { query: "founder" } }] },
      { text: "Alumnx was founded by someone else [s9-9]." },
      { text: "It was founded by a stranger [s8-1]." },
    ];
    const r = await run("Who founded Alumnx?");
    expect(r.done.groundingAction).toBe("refused");
  });

  it("does not let a number from the user's own question back a KB claim", async () => {
    h.script = [
      { calls: [{ name: "search_knowledge_base", args: { query: "fee" } }] },
      { text: "Yes, the fee is ₹99,999 [s3-0]." },
      { text: "Yes, ₹99,999 [s3-0]." },
    ];
    const r = await run("Is the fee ₹99,999?");
    expect(r.done.groundingAction).toBe("refused");
  });

  it("replaces an empty answer instead of saving a blank bubble", async () => {
    h.script = [{ calls: [{ name: "search_knowledge_base", args: { query: "fee" } }] }, { text: "" }, { text: "" }];
    const r = await run("What is the fee?");
    expect(r.done.groundingAction).toBe("refused");
    expect(r.evs.some((e) => e.type === "replace" && e.text.length > 0)).toBe(true);
  });

  it("uses a job intro, not the KB refusal, when a job answer fails the check", async () => {
    h.script = [
      { calls: [{ name: "find_jobs_by_keyword", args: { keywords: "react" } }] },
      { text: "This pays ₹40 lakh a year." },
      { text: "It pays ₹40 lakh." },
    ];
    const r = await run("Find React jobs");
    expect(r.done.groundingAction).toBe("refused");
    const last = r.evs.filter((e) => e.type === "replace").at(-1) as Extract<ChatEvent, { type: "replace" }>;
    expect(last.text).toMatch(/roles I found on the Alumnx job portal/);
  });

  it("accepts a job answer that restates the candidate's years from the resume", async () => {
    const file = new File(["%PDF-1.7"], "r.pdf", { type: "application/pdf" });
    h.script = [{ calls: [{ name: "find_jobs_for_resume" }] }, { text: "With your 2 years of experience, the React Developer role at Acme fits." }];
    const r = await run("Find jobs for me", file);
    expect(r.done.groundingAction).toBe("pass");
  });

  it("checks limits before it creates a conversation", async () => {
    const { checkLimits } = await import("@/server/infra/limits");
    vi.mocked(checkLimits).mockRejectedValueOnce(new Error("limit"));
    await expect(run("hi")).rejects.toThrow("limit");
    expect(h.queries.some((x) => x.q.includes("insert into core.conversations"))).toBe(false);
  });

  it("saves the tools used, the model and the prompt version with the reply", async () => {
    h.script = [{ calls: [{ name: "find_jobs_by_keyword", args: { keywords: "react developer" } }] }, { text: "I found 1 React job." }];
    await run("Find React developer jobs");
    const reply = h.queries.find((x) => x.q.includes("insert into core.messages") && x.q.includes("'assistant'"))!;
    const meta = JSON.parse(String(reply.values.at(-1)));
    expect(meta.tools).toEqual(["find_jobs_by_keyword"]);
    expect(meta.model).toBe("gemini-3.1-flash-lite");
    expect(meta.promptVersion).toBe("agent-v2");
    expect(h.saved.length).toBe(1);
  });
});
