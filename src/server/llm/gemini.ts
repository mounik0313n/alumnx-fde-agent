import { GoogleGenAI, type Content } from "@google/genai";
import { addSpend } from "../limits";
import { sql } from "../db";

// Price per 1M tokens in USD (input, output). Thinking tokens are billed as output.
// gemini-3.8-flash uses the price that applies from 1 Jan 2027.
export const PRICES: Record<string, [number, number]> = {
  "gemini-3.1-flash-lite": [0.25, 1.5],
  "gemini-3.5-flash-lite": [0.3, 2.5],
  "gemini-3.8-flash": [1.5, 7.5],
  "gemini-3.6-flash": [1.5, 7.5],
  "gemini-embedding-2": [0.15, 0],
};

// If a model is rate limited or failing, try its stand-in once.
const FALLBACK: Record<string, string> = {
  "gemini-3.8-flash": "gemini-3.6-flash",
  "gemini-3.5-flash-lite": "gemini-3.1-flash-lite",
  "gemini-3.1-flash-lite": "gemini-3.5-flash-lite",
};

/** Per-minute quota exceeded (429): retrying the same model immediately is pointless. */
const quotaHit = (e: unknown) => /429|RESOURCE_EXHAUSTED/.test(String((e as Error)?.message ?? e));

/**
 * Quota cool-down: after a 429 a model is skipped for a while (60 s for a per-minute limit, 15 minutes for the
 * free tier's daily limit), so each call goes straight to the stand-in instead of wasting a request and ~0.3 s.
 */
const cooldown = new Map<string, number>();
function noteQuota(model: string, e: unknown) {
  if (!quotaHit(e)) return;
  const daily = /per.?day|requests_per_day|free_tier_requests/i.test(String((e as Error)?.message ?? e));
  cooldown.set(model, Date.now() + (daily ? 15 * 60_000 : 60_000));
}
const cooling = (m: string) => (cooldown.get(m) ?? 0) > Date.now();

/** Same model twice (Gemini 503s are often momentary), then its stand-in. A cooling model goes straight to the stand-in. */
const attempts = (m: string) =>
  (cooling(m) && FALLBACK[m] ? [FALLBACK[m]] : [m, m, FALLBACK[m]]).filter(Boolean) as string[];

export type Stage =
  | "planner" | "composer" | "composer_retry" | "resume_profile" | "job_rerank"
  | "sentiment" | "summary" | "embed_query" | "embed_kb" | "eval" | "resume_ocr";

export type UsageCtx = { userId?: string; conversationId?: string; messageId?: string };

export type Usage = {
  stage: Stage; model: string; inputTokens: number; outputTokens: number;
  thinkingTokens: number; costUsd: number; latencyMs: number; ok: boolean;
};

let client: GoogleGenAI | null = null;
const ai = () => (client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! }));

export const models = {
  chat: () => process.env.GEMINI_CHAT_MODEL ?? "gemini-3.1-flash-lite",
  fast: () => process.env.GEMINI_FAST_MODEL ?? "gemini-3.1-flash-lite",
  reasoning: () => process.env.GEMINI_REASONING_MODEL ?? "gemini-3.8-flash",
  embed: () => process.env.GEMINI_EMBED_MODEL ?? "gemini-embedding-2",
};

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
    await addSpend(ctx.userId, u.costUsd);
  } catch (e) {
    console.error("usage log failed", e);
  }
}

function retryable(e: unknown) {
  const s = String((e as { status?: number })?.status ?? (e as Error)?.message ?? "");
  return /429|500|502|503|504|RESOURCE_EXHAUSTED|UNAVAILABLE|overloaded|timeout|aborted/i.test(s);
}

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
  /** Cancels the call (stream only): no retry, no fallback. */
  signal?: AbortSignal;
};

// Gemini 3.1 Flash Lite accepts thinkingBudget 0; 3.5 Flash Lite rejects it and needs thinkingLevel MINIMAL.
function thinking(model: string, budget?: number) {
  if (budget) return { thinkingBudget: budget };
  return model.includes("3.1") ? { thinkingBudget: 0 } : { thinkingLevel: "MINIMAL" as never };
}

function config(a: GenArgs, model: string, signal: AbortSignal) {
  return {
    systemInstruction: a.system,
    temperature: a.temperature ?? 0.2,
    maxOutputTokens: a.maxOutputTokens,
    thinkingConfig: thinking(model, a.thinkingBudget),
    ...(a.jsonSchema ? { responseMimeType: "application/json", responseJsonSchema: a.jsonSchema } : {}),
    abortSignal: signal,
  };
}

/** One model call with timeout, one fallback, and a usage row. */
export async function generate<T = string>(a: GenArgs): Promise<{ text: string; data: T; usage: Usage }> {
  const tryModels = attempts(a.model);
  let lastErr: unknown;
  for (const [i, model] of tryModels.entries()) {
    if (i === 1) { if (quotaHit(lastErr)) continue; await new Promise((r) => setTimeout(r, 700)); } // a quota error won't clear in 0.7 s: go to the stand-in model
    const t0 = Date.now();
    // The stand-in is slower (about 5 s on the free tier): give it extra time rather than fail the step.
    const signal = AbortSignal.timeout(model === a.model ? (a.timeoutMs ?? 20_000) : Math.max(a.timeoutMs ?? 20_000, 12_000));
    try {
      const r = await ai().models.generateContent({ model, contents: a.contents, config: config(a, model, signal) });
      const m = r.usageMetadata ?? {};
      const usage: Usage = {
        stage: a.stage, model, inputTokens: m.promptTokenCount ?? 0, outputTokens: m.candidatesTokenCount ?? 0,
        thinkingTokens: m.thoughtsTokenCount ?? 0, costUsd: 0, latencyMs: Date.now() - t0, ok: true,
      };
      usage.costUsd = cost(model, usage.inputTokens, usage.outputTokens, usage.thinkingTokens);
      await logUsage(usage, a.ctx ?? {});
      const text = r.text ?? "";
      const data = (a.jsonSchema ? JSON.parse(text) : text) as T;
      return { text, data, usage };
    } catch (e) {
      lastErr = e;
      noteQuota(model, e);
      await logUsage({ stage: a.stage, model, inputTokens: 0, outputTokens: 0, thinkingTokens: 0, costUsd: 0,
        latencyMs: Date.now() - t0, ok: false }, a.ctx ?? {});
      if (!retryable(e) && !(e instanceof SyntaxError)) break;
    }
  }
  throw lastErr;
}

/** Streamed call. Yields text pieces; `done` resolves with usage after the stream ends. */
export function stream(a: GenArgs) {
  let resolveDone!: (u: Usage) => void;
  let rejectDone!: (e: unknown) => void;
  const done = new Promise<Usage>((res, rej) => { resolveDone = res; rejectDone = rej; });
  done.catch(() => {});

  async function* run(): AsyncGenerator<string> {
    const tryModels = attempts(a.model);
    let lastErr: unknown;
    for (const [i, model] of tryModels.entries()) {
      if (i === 1) { if (quotaHit(lastErr)) continue; await new Promise((r) => setTimeout(r, 700)); }
      const t0 = Date.now();
      let yielded = false;
      const ac = new AbortController();
      const total = setTimeout(() => ac.abort(new Error("timeout")), a.timeoutMs ?? 30_000);
      // An overloaded model can hang for a minute: if no first token within 7 s, move to the fallback.
      const first = setTimeout(() => ac.abort(new Error("first token timeout")), model === a.model ? 7_000 : 12_000);
      const cancel = () => ac.abort(new Error("cancelled"));
      if (a.signal?.aborted) cancel();
      a.signal?.addEventListener("abort", cancel, { once: true });
      try {
        const it = await ai().models.generateContentStream({ model, contents: a.contents, config: config(a, model, ac.signal) });
        let m: Record<string, number | undefined> = {};
        for await (const chunk of it) {
          if (chunk.usageMetadata) m = chunk.usageMetadata as typeof m;
          const t = chunk.text;
          if (t) { if (!yielded) clearTimeout(first); yielded = true; yield t; }
        }
        clearTimeout(total);
        const usage: Usage = {
          stage: a.stage, model, inputTokens: m.promptTokenCount ?? 0, outputTokens: m.candidatesTokenCount ?? 0,
          thinkingTokens: m.thoughtsTokenCount ?? 0, costUsd: 0, latencyMs: Date.now() - t0, ok: true,
        };
        usage.costUsd = cost(model, usage.inputTokens, usage.outputTokens, usage.thinkingTokens);
        await logUsage(usage, a.ctx ?? {});
        resolveDone(usage);
        return;
      } catch (e) {
        lastErr = e;
        noteQuota(model, e);
        await logUsage({ stage: a.stage, model, inputTokens: 0, outputTokens: 0, thinkingTokens: 0, costUsd: 0,
          latencyMs: Date.now() - t0, ok: false }, a.ctx ?? {});
        clearTimeout(total); clearTimeout(first);
        if (a.signal?.aborted || yielded || !retryable(e)) break; // cancelled, or never restart a half-sent answer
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
  const call = () => ai().models.embedContent({
    model, contents: texts.map((text) => ({ parts: [{ text }] })), config: { outputDimensionality: 768, taskType: task },
  });
  const r = await call().catch(async (e) => { if (!retryable(e)) throw e; await new Promise((x) => setTimeout(x, 800)); return call(); });
  const vectors = (r.embeddings ?? []).map((e) => normalise(e.values ?? []));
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
