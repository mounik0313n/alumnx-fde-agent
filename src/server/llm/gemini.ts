import { GoogleGenAI, FunctionCallingConfigMode, type Content, type FunctionCall, type Part } from "@google/genai";
import { addSpend } from "@/server/infra/limits";
import { limiter } from "@/server/infra/redis";
import { sql } from "@/server/infra/db";
import { isQuota, isRetryable, isUnavailable } from "./errors";

// Price per 1M tokens in USD (input, output). Thinking tokens are billed as output.
// One chat model for every step (planning a tool call, answering, resume profile, job re-rank, sentiment, summary).
export const CHAT_MODEL = "gemini-3.1-flash-lite";
export const EMBED_MODEL = "gemini-embedding-2";
export const PRICES: Record<string, [number, number]> = {
  [CHAT_MODEL]: [0.25, 1.5],
  [EMBED_MODEL]: [0.15, 0],
};

/**
 * How long to wait before retry number `attempt` (1 or 2), or -1 for no retry. A quota error is never retried
 * at once. A relay outage (5xx, connection reset) gets two retries, 1 s and 2.5 s apart, enough to ride out a
 * proxy restart blip; anything else retryable gets one retry after 0.7 s.
 */
function retryWait(e: unknown, attempt: number): number {
  if (isQuota(e)) return -1;
  if (isUnavailable(e)) return attempt === 1 ? 1000 : 2500;
  return attempt === 1 ? 700 : -1;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type Stage =
  | "agent" | "agent_retry" | "resume_profile" | "job_rerank"
  | "sentiment" | "summary" | "embed_query" | "embed_kb" | "eval" | "resume_ocr";

export type UsageCtx = { userId?: string; conversationId?: string; messageId?: string };

export type Usage = {
  stage: Stage; model: string; inputTokens: number; outputTokens: number;
  thinkingTokens: number; costUsd: number; latencyMs: number; ok: boolean;
};

let client: GoogleGenAI | null = null;
// GEMINI_BASE_URL points the SDK at the Alumnx key relay; unset = Google directly.
const ai = () => (client ??= new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY!,
  ...(process.env.GEMINI_BASE_URL ? { httpOptions: { baseUrl: process.env.GEMINI_BASE_URL } } : {}),
}));
/** True when calls go through the Alumnx relay (text only, one text per embedding call). */
export const viaRelay = () => Boolean(process.env.GEMINI_BASE_URL);

export const models = { chat: () => CHAT_MODEL, embed: () => EMBED_MODEL };

export type RelayUsage = { budgetUsd: number; spentUsd: number; remainingUsd: number; requests: number };
/** Budget and spend as the Alumnx relay counts them (null when not on the relay or it doesn't answer). */
export async function relayUsage(): Promise<RelayUsage | null> {
  const base = process.env.GEMINI_BASE_URL;
  if (!base) return null;
  try {
    const r = await fetch(new URL("/v1/usage", base), {
      headers: { Authorization: `Bearer ${process.env.GEMINI_API_KEY}` }, signal: AbortSignal.timeout(4000), cache: "no-store",
    });
    if (!r.ok) return null;
    const j = await r.json() as { budget_usd?: number; spent_usd?: number; remaining_usd?: number; requests?: number };
    return { budgetUsd: Number(j.budget_usd ?? 0), spentUsd: Number(j.spent_usd ?? 0), remainingUsd: Number(j.remaining_usd ?? 0), requests: Number(j.requests ?? 0) };
  } catch { return null; }
}

export function cost(model: string, input: number, output: number, thinking: number) {
  const [pi, po] = PRICES[model] ?? [0, 0];
  return (input * pi + (output + thinking) * po) / 1_000_000;
}

async function logUsage(u: Usage, ctx: UsageCtx) {
  try {
    await sql`insert into core.usage (user_id, conversation_id, message_id, stage, model, input_tokens,
      output_tokens, thinking_tokens, cost_usd, latency_ms, ok)
      values (${ctx.userId ?? null}, ${ctx.conversationId ?? null}, ${ctx.messageId ?? null}, ${u.stage},
      ${u.model}, ${u.inputTokens}, ${u.outputTokens}, ${u.thinkingTokens}, ${u.costUsd}, ${u.latencyMs}, ${u.ok})`;
  } catch (e) {
    console.error("usage log failed", e);
  }
  // Counted even if the row could not be written, so the daily caps still see the spend.
  await addSpend(ctx.userId, u.costUsd).catch((e) => console.error("spend counter failed", e));
}

const retryable = isRetryable;

type GenArgs = {
  stage: Stage;
  model: string;
  system?: string;
  contents: string | Content[];
  jsonSchema?: object; // when set, the reply is parsed as JSON
  thinkingBudget?: number;
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
  ctx?: UsageCtx;
  /** Function declarations the model may call (agent calls only). */
  tools?: object[];
  /** Force a call to one of these tools on this turn (e.g. a resume was attached). */
  forceTools?: string[];
  /** Cancels the call (stream only): no retry. */
  signal?: AbortSignal;
};

function config(a: GenArgs, signal: AbortSignal) {
  return {
    systemInstruction: a.system,
    temperature: a.temperature ?? 0.2,
    maxOutputTokens: a.maxOutputTokens,
    thinkingConfig: { thinkingBudget: a.thinkingBudget ?? 0 }, // no thinking: cheapest and fastest
    ...(a.jsonSchema ? { responseMimeType: "application/json", responseJsonSchema: a.jsonSchema } : {}),
    ...(a.tools?.length ? {
      tools: [{ functionDeclarations: a.tools as never }],
      toolConfig: { functionCallingConfig: a.forceTools?.length
        ? { mode: FunctionCallingConfigMode.ANY, allowedFunctionNames: a.forceTools }
        : { mode: FunctionCallingConfigMode.AUTO } },
    } : {}),
    abortSignal: signal,
  };
}

const usageOf = (a: GenArgs, model: string, m: Record<string, number | undefined>, t0: number): Usage => {
  const u: Usage = {
    stage: a.stage, model, inputTokens: m.promptTokenCount ?? 0, outputTokens: m.candidatesTokenCount ?? 0,
    thinkingTokens: m.thoughtsTokenCount ?? 0, costUsd: 0, latencyMs: Date.now() - t0, ok: true,
  };
  u.costUsd = cost(model, u.inputTokens, u.outputTokens, u.thinkingTokens);
  return u;
};
const failed = (a: GenArgs, model: string, t0: number): Usage =>
  ({ stage: a.stage, model, inputTokens: 0, outputTokens: 0, thinkingTokens: 0, costUsd: 0, latencyMs: Date.now() - t0, ok: false });

/**
 * App-wide model-call budget per minute (GEMINI_RPM, the relay's limit), shared by every server instance through
 * Redis. A call waits up to 10 s for a free slot instead of failing on the provider's 429; past that it fails with
 * a 429-style error, which the chat turns into "very busy, try again in a minute". Off without Redis or GEMINI_RPM.
 */
export async function relaySlot(waitMs = 10_000): Promise<void> {
  const rpm = Number(process.env.GEMINI_RPM ?? 0);
  const rl = rpm > 0 ? limiter("llm", Math.max(1, rpm - 2), "1 m") : null; // 2 spare for retries and other callers
  if (!rl) return;
  let ok = true;
  try {
    ok = (waitMs > 0 ? await rl.blockUntilReady("all", waitMs) : await rl.limit("all")).success;
  } catch { return; } // Redis down: don't block the call
  // `local`: no request was sent, so there is no usage row to write.
  if (!ok) throw Object.assign(new Error("429 RESOURCE_EXHAUSTED: app-wide model calls per minute"), { status: 429, local: true });
}

/** Background stages give way to people waiting for a reply: no free slot means fail now, and the queue retries later. */
const BACKGROUND = new Set(["sentiment", "summary"]);

/** One model call with a timeout and one retry on the same model (not on a quota error), and a usage row. */
export async function generate<T = string>(a: GenArgs): Promise<{ text: string; data: T; usage: Usage }> {
  const model = a.model;
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) { const w = retryWait(lastErr, attempt); if (w < 0) break; await sleep(w); }
    const t0 = Date.now();
    try {
      await relaySlot(BACKGROUND.has(a.stage) ? 0 : 10_000);
      const r = await ai().models.generateContent({ model, contents: a.contents, config: config(a, AbortSignal.timeout(a.timeoutMs ?? 20_000)) });
      const usage = usageOf(a, model, (r.usageMetadata ?? {}) as Record<string, number>, t0);
      await logUsage(usage, a.ctx ?? {});
      const text = r.text ?? "";
      return { text, data: (a.jsonSchema ? JSON.parse(text) : text) as T, usage };
    } catch (e) {
      lastErr = e;
      if (!(e as { local?: boolean }).local) await logUsage(failed(a, model, t0), a.ctx ?? {});
      if (!retryable(e) && !(e instanceof SyntaxError)) break;
    }
  }
  throw lastErr;
}

/** What one agent turn produced: the text it streamed, any tool calls, and the model's content to put back in history. */
export type AgentTurn = { usage: Usage; functionCalls: FunctionCall[]; content: Content };

/**
 * Streamed call. Yields text pieces as they arrive; `done` resolves with usage, the tool calls the model made
 * (if any) and the model's own content (kept verbatim, with any thought signatures, for the next turn).
 * One retry on the same model if it fails before sending anything.
 */
export function stream(a: GenArgs) {
  let resolveDone!: (t: AgentTurn) => void;
  let rejectDone!: (e: unknown) => void;
  const done = new Promise<AgentTurn>((res, rej) => { resolveDone = res; rejectDone = rej; });
  done.catch(() => {});

  async function* run(): AsyncGenerator<string> {
    const model = a.model;
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt > 0) { const w = retryWait(lastErr, attempt); if (w < 0) break; await sleep(w); }
      // Wait for a slot first: the first-token and total timers must not count time spent queueing.
      try { await relaySlot(); } catch (e) { lastErr = e; break; }
      const t0 = Date.now();
      let yielded = false;
      const ac = new AbortController();
      const total = setTimeout(() => ac.abort(new Error("timeout")), a.timeoutMs ?? 30_000);
      const first = setTimeout(() => ac.abort(new Error("first token timeout")), 10_000); // a hung call: retry it
      const cancel = () => ac.abort(new Error("cancelled"));
      if (a.signal?.aborted) cancel();
      a.signal?.addEventListener("abort", cancel, { once: true });
      let m: Record<string, number | undefined> = {};
      let logged = false;
      try {
        const it = await ai().models.generateContentStream({ model, contents: a.contents, config: config(a, ac.signal) });
        const parts: Part[] = [];
        const calls: FunctionCall[] = [];
        for await (const chunk of it) {
          clearTimeout(first);
          if (chunk.usageMetadata) m = chunk.usageMetadata as typeof m;
          for (const p of chunk.candidates?.[0]?.content?.parts ?? []) {
            parts.push(p);
            if (p.functionCall) calls.push(p.functionCall);
            if (p.text && !p.thought) { yielded = true; yield p.text; }
          }
        }
        clearTimeout(total);
        const usage = usageOf(a, model, m, t0);
        await logUsage(usage, a.ctx ?? {}); logged = true;
        resolveDone({ usage, functionCalls: calls, content: { role: "model", parts } });
        return;
      } catch (e) {
        lastErr = e;
        // Tokens the call used before it failed still count against the budget. A local limiter refusal sent nothing.
        if (!(e as { local?: boolean }).local) await logUsage(m.promptTokenCount ? { ...usageOf(a, model, m, t0), ok: false } : failed(a, model, t0), a.ctx ?? {});
        logged = true;
        clearTimeout(total); clearTimeout(first);
        if (a.signal?.aborted || yielded || !retryable(e)) break; // cancelled, or never restart a half-sent answer
      } finally {
        // The reader stopped early (the generator was returned): stop the call and still count what it used.
        if (!logged) { clearTimeout(total); clearTimeout(first); ac.abort(new Error("cancelled")); await logUsage({ ...usageOf(a, model, m, t0), ok: false }, a.ctx ?? {}); }
      }
    }
    rejectDone(lastErr);
    throw lastErr;
  }
  return { chunks: run(), done };
}

/** Embeddings at 768 dimensions. */
export async function embed(texts: string[], task: "RETRIEVAL_QUERY" | "RETRIEVAL_DOCUMENT", ctx: UsageCtx = {}) {
  const model = models.embed();
  const t0 = Date.now();
  // gemini-embedding-2 takes one text per call, so texts are embedded one by one.
  const one = async (text: string) => (await relaySlot(), ai().models.embedContent({
    model, contents: [{ parts: [{ text }] }], config: { outputDimensionality: 768, taskType: task, abortSignal: AbortSignal.timeout(8000) },
  }));
  const vectors: number[][] = [];
  for (const text of texts) {
    const r = await one(text).catch(async (e) => {
      if (!retryable(e) || (e as { local?: boolean }).local) throw e; // a local limiter refusal already waited its 10 s
      await new Promise((x) => setTimeout(x, 800)); return one(text);
    });
    vectors.push(normalise(r.embeddings?.[0]?.values ?? []));
  }
  // The embed API does not return token counts; estimate at 4 characters per token.
  const inputTokens = Math.ceil(texts.join(" ").length / 4);
  const usage: Usage = {
    stage: task === "RETRIEVAL_QUERY" ? "embed_query" : "embed_kb", model, inputTokens, outputTokens: 0,
    thinkingTokens: 0, costUsd: cost(model, inputTokens, 0, 0), latencyMs: Date.now() - t0, ok: true,
  };
  await logUsage(usage, ctx);
  return { vectors, usage };
}

// Truncated embeddings must be re-normalised for cosine distance.
function normalise(v: number[]) {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
}
