import { randomUUID } from "node:crypto";
import type { Content } from "@google/genai";
import { sql } from "../db";
import { generate, stream, models, type Usage } from "../llm/gemini";
import { searchKb, kbChunks, type Hit } from "../kb";
import { checkLimits } from "../limits";
import { checkGrounding } from "./grounding";
import {
  PLANNER_SYSTEM, PLAN_SCHEMA, COMPOSER_SYSTEM, SMALL_TALK_REPLY, OUT_OF_SCOPE_REPLY, SAFE_REFUSAL,
  isGreeting, type Plan,
} from "./prompts";
import { findJobs } from "../jobs";
import { extractResumeText, stripContactDetails, buildProfile } from "../jobs/resume";
import {
  UserFacingError, type ChatEvent, type Citation, type JobCard, type ResumeProfile, type Session, type StageUsage,
} from "../types";

export type ChatInput = { session: Session; conversationId?: string; message: string; file?: File | null; saveProfile: boolean };
export type ChatOutcome = { conversationId: string; userMessageId: string; assistantMessageId: string; turn: number } | null;

// ADR-014: the day-1 eval chose the whole KB in the prompt (21/24 vs 18/24 facts, faster first word).
const kbMode = () => (process.env.KB_MODE === "hybrid" ? "hybrid" : "whole");
const toStage = (u: Usage | StageUsage): StageUsage => ({
  stage: u.stage, model: u.model, inputTokens: u.inputTokens, outputTokens: u.outputTokens,
  thinkingTokens: u.thinkingTokens, costUsd: u.costUsd, latencyMs: u.latencyMs,
});
// Words that may need a tool other than the KB, or a follow-up rewrite: these go through the planner.
const NEEDS_PLANNER = /\b(job|jobs|resume|cv|profile|skills?|role|roles|opening|vacanc|hiring|apply|match|that|this|it|they|those|above|previous|earlier|more)\b/i;
// The model sometimes writes s3.0-0 for s3-0.
const normId = (i: string) => i.trim().toLowerCase().replace(/^(s\d)\.0-/, "$1-");
const MARKER = /\s?\[((?:s[0-9a-z.]+-\d+)(?:\s*,\s*s[0-9a-z.]+-\d+)*)\]/gi;

/** Runs one message through the agent. Yields events for the client; `outcome` is set when it is saved. */
export async function* runChat(input: ChatInput, outcome: { value: ChatOutcome }): AsyncGenerator<ChatEvent> {
  const t0 = Date.now();
  const { session } = input;
  let message = input.message.trim().slice(0, 2000);
  if (!message && input.file) message = "Please analyse my resume and find matching jobs.";
  if (!message) throw new UserFacingError("Please type a message.");
  // Limits and conversation in parallel (each Neon call is a round trip; ADR-013).
  let conversationId = input.conversationId;
  const [, convRows] = await Promise.all([
    checkLimits(session.userId),
    conversationId
      ? sql`select summary from core.conversations where id = ${conversationId} and user_id = ${session.userId}`
      : sql`insert into core.conversations (user_id, title) values (${session.userId},
          ${(input.file ? `Resume: ${input.file.name}` : message).slice(0, 60)}) returning id, summary`,
  ]);
  const conv = convRows[0] as { id?: string; summary: string | null } | undefined;
  if (!conv) throw new UserFacingError("That conversation was not found.");
  conversationId ??= conv.id!;
  const past = input.conversationId
    ? ((await sql`select role, content from core.messages where conversation_id = ${conversationId}
        order by created_at desc limit 8`) as { role: "user" | "assistant"; content: string }[]).reverse()
    : [];

  const userMessageId = randomUUID();
  const assistantMessageId = randomUUID();
  // Written while the planner runs; awaited before the reply is saved.
  // Promise.resolve runs the Neon query exactly once (its query object re-runs on every await).
  const userSaved = Promise.resolve(sql`insert into core.messages (id, conversation_id, role, content, meta)
    values (${userMessageId}, ${conversationId}, 'user', ${message}, ${JSON.stringify(input.file ? { attachment: input.file.name } : {})})`);
  userSaved.catch(() => {});
  yield { type: "meta", conversationId, userMessageId, assistantMessageId };

  const ctx = { userId: session.userId, conversationId, messageId: assistantMessageId };
  const usages: StageUsage[] = [];

  // Plan. Greetings skip the planner; the KB search starts at the same time as the planner (ADR-013).
  let plan: Plan;
  let speculative: Promise<Hit[]> | null = null;
  if (isGreeting(message) && !input.file) {
    plan = { category: "small_talk", standaloneQuery: message, steps: [] };
  } else if (kbMode() === "whole" && !input.file && !NEEDS_PLANNER.test(message)) {
    // Fast path (ADR-013): a plain question needs only the KB, which is already in the prompt.
    // The question type is labelled after the reply, with the sentiment call.
    plan = { category: "pending" as Plan["category"], standaloneQuery: message, steps: ["search_kb"] };
  } else {
    if (kbMode() === "hybrid") {
      speculative = searchKb(message, ctx).then((r) => { usages.push(toStage(r.usage)); return r.hits; });
      speculative.catch(() => {});
    }
    const history = past.slice(-4).map((m) => `${m.role}: ${m.content.slice(0, 400)}`).join("\n");
    try {
      const r = await generate<Plan>({
        stage: "planner", model: models.fast(), system: PLANNER_SYSTEM, jsonSchema: PLAN_SCHEMA, temperature: 0,
        contents: `attached=${Boolean(input.file)}\n<history>\n${history}\n</history>\nMessage: ${message}`, ctx, timeoutMs: 8000,
      });
      usages.push(toStage(r.usage));
      plan = r.data;
    } catch {
      plan = { category: "programs_curriculum", standaloneQuery: message, steps: ["search_kb"] }; // safe default
    }
    if (input.file && !plan.steps.includes("analyse_resume")) plan.steps = ["analyse_resume", "find_jobs"];
  }

  // Execute
  let hits: Hit[] = [];
  let profile: ResumeProfile | null = null;
  let resumeText = "";
  let jobs: JobCard[] = [];
  let jobsNote = "";
  for (const step of plan.steps.slice(0, 3)) {
    if (step === "search_kb") {
      yield { type: "status", text: "Searching the Knowledge Base" };
      if (kbMode() === "whole") {
        hits = kbChunks().map((c) => ({ ...c, score: 1, vecSim: 1 }));
      } else {
        hits = (await speculative) ?? [];
        // Search again with the rewritten question only for follow-ups (when there is history).
        if (past.length && plan.standaloneQuery && plan.standaloneQuery.toLowerCase() !== message.toLowerCase()) {
          const r = await searchKb(plan.standaloneQuery, ctx);
          usages.push(toStage(r.usage));
          const seen = new Set(hits.map((h) => h.id));
          hits = [...r.hits.filter((h) => !seen.has(h.id)), ...hits].slice(0, 6);
        }
      }
    } else if (step === "analyse_resume" && input.file) {
      yield { type: "status", text: "Reading your resume" };
      resumeText = stripContactDetails(await extractResumeText(input.file));
      const r = await buildProfile(resumeText, ctx);
      usages.push(r.usage);
      profile = r.profile;
      if (input.saveProfile) {
        await sql`insert into core.profiles (user_id, profile) values (${session.userId}, ${JSON.stringify(profile)})
          on conflict (user_id) do update set profile = excluded.profile, updated_at = now()`;
      }
    } else if (step === "get_profile") {
      const rows = (await sql`select profile from core.profiles where user_id = ${session.userId}`) as { profile: ResumeProfile }[];
      profile = rows[0]?.profile ?? null;
    } else if (step === "find_jobs" && profile) {
      yield { type: "status", text: "Finding and ranking jobs on Alumnx" };
      const r = await findJobs(profile, resumeText || profile.summary, ctx);
      usages.push(...r.usages);
      jobs = r.jobs;
      jobsNote = r.note ?? "";
      yield { type: "jobs", jobs, profile };
    }
  }

  // Compose
  let answer = "";
  let ttfwMs = 0;
  const cited = new Set<string>();
  const usesKb = hits.length > 0;
  if (plan.category === "small_talk" || plan.category === "out_of_scope") {
    answer = plan.category === "small_talk" ? SMALL_TALK_REPLY : OUT_OF_SCOPE_REPLY;
    ttfwMs = Date.now() - t0;
    yield { type: "delta", text: answer };
  } else {
    const blocks = [
      conv?.summary ? `<summary>${conv.summary}</summary>` : "",
      usesKb ? `<kb>\n${hits.map((h) => `[${h.id}] ${h.section}\n${h.content}`).join("\n\n")}\n</kb>` : "<kb>(nothing retrieved)</kb>",
      profile ? `<profile>${JSON.stringify(profile)}</profile>` : "",
      plan.steps.includes("find_jobs")
        ? `<jobs>${profile ? JSON.stringify(jobs.map(({ title, company, location, score, stretch, why, missingSkills }) => ({ title, company, location, score, stretch, why, missingSkills }))) : "(no resume yet: ask the user to attach a PDF or Word resume)"}${jobsNote ? `\nnote: ${jobsNote}` : ""}</jobs>`
        : "",
      `Question: ${message}${plan.standaloneQuery !== message ? `\n(meaning: ${plan.standaloneQuery})` : ""}`,
    ].filter(Boolean).join("\n\n");
    const contents: Content[] = [
      ...past.map((m) => ({ role: m.role === "user" ? "user" : "model", parts: [{ text: m.content.slice(0, 1500) }] })),
      { role: "user", parts: [{ text: blocks }] },
    ];
    const s = stream({ stage: "composer", model: models.chat(), system: COMPOSER_SYSTEM, contents, temperature: 0.3, ctx });
    let pending = "";
    const emit = (final: boolean) => {
      // Hold back a possibly unfinished [marker], strip complete ones, collect their ids.
      const cut = final ? pending.length : (pending.lastIndexOf("[") > pending.lastIndexOf("]") ? pending.lastIndexOf("[") : pending.length);
      let out = pending.slice(0, cut);
      pending = pending.slice(cut);
      out = out.replace(MARKER, (_, ids: string) => { ids.split(",").forEach((i) => cited.add(normId(i))); return ""; });
      return out.replace(/\s+([,.;:!?])/g, "$1").replace(/,([.!?])/g, "$1");
    };
    for await (const piece of s.chunks) {
      answer += piece;
      pending += piece;
      const out = emit(false);
      if (out) {
        if (!ttfwMs) ttfwMs = Date.now() - t0;
        yield { type: "delta", text: out };
      }
    }
    const tail = emit(true);
    if (tail) yield { type: "delta", text: tail };
    usages.push(toStage(await s.done));
  }

  // Grounding check (ADR-012)
  let grounded = true;
  let groundingAction: "pass" | "retry_pass" | "refused" | "skipped" = "skipped";
  let missingFacts: string[] = [];
  const retrieved = new Map(hits.map((h) => [h.id, `${h.section}\n${h.content}`]));
  const trusted = `support@alumnx.com\n${message}\n${JSON.stringify(profile ?? {})}\n${JSON.stringify(jobs)}`;
  let display = answer.replace(MARKER, "").replace(/\s+([,.;:!?])/g, "$1").replace(/,([.!?])/g, "$1").trim();
  if (usesKb || plan.steps.includes("find_jobs")) {
    const g = checkGrounding(answer, [...cited], retrieved, trusted);
    grounded = g.ok;
    missingFacts = [...g.missingFacts, ...g.badCitations];
    groundingAction = "pass";
    if (!g.ok) {
      yield { type: "status", text: "Double-checking the facts" };
      try {
        const r = await generate({
          stage: "composer_retry", model: models.chat(), system: COMPOSER_SYSTEM, temperature: 0,
          contents: [{ role: "user", parts: [{ text:
            `${retrieved.size ? `<kb>\n${[...retrieved].map(([id, t]) => `[${id}] ${t}`).join("\n\n")}\n</kb>\n\n` : ""}${jobs.length ? `<jobs>${JSON.stringify(jobs)}</jobs>\n\n` : ""}Question: ${message}\n\nYour previous answer contained facts not found in the cited KB text (${[...g.missingFacts, ...g.badCitations].join(", ")}). Answer again using only facts written in <kb>, cite chunk ids, or say you don't have the information.` }] }],
          ctx,
        });
        usages.push(toStage(r.usage));
        const ids = new Set<string>();
        r.text.replace(MARKER, (_, x: string) => { x.split(",").forEach((i) => ids.add(normId(i))); return ""; });
        const g2 = checkGrounding(r.text, [...ids], retrieved, trusted);
        if (g2.ok) { display = r.text.replace(MARKER, "").trim(); cited.clear(); ids.forEach((i) => cited.add(i)); groundingAction = "retry_pass"; }
        else { display = SAFE_REFUSAL; cited.clear(); groundingAction = "refused"; }
      } catch {
        display = SAFE_REFUSAL; cited.clear(); groundingAction = "refused";
      }
      yield { type: "replace", text: display };
    }
  }

  // Save the reply and its event in one transaction (outbox)
  const citations: Citation[] = [...cited].filter((id) => retrieved.has(id))
    .map((id) => ({ id, section: hits.find((h) => h.id === id)!.section }));
  const usage = {
    stages: usages,
    totalTokens: usages.reduce((s, u) => s + u.inputTokens + u.outputTokens + u.thinkingTokens, 0),
    totalCostUsd: usages.reduce((s, u) => s + u.costUsd, 0),
  };
  const meta = { usage, ttfwMs, grounded, groundingAction, missingFacts, kbMode: kbMode(), totalMs: Date.now() - t0 };
  const turn = Math.floor(past.length / 2) + 1;
  await userSaved;
  await sql.transaction([
    sql`insert into core.messages (id, conversation_id, role, content, category, citations, jobs, meta)
      values (${assistantMessageId}, ${conversationId}, 'assistant', ${display}, ${plan.category === ("pending" as string) ? null : plan.category},
      ${JSON.stringify(citations)}, ${jobs.length ? JSON.stringify(jobs) : null}, ${JSON.stringify(meta)})`,
    sql`update core.conversations set updated_at = now() where id = ${conversationId}`,
    sql`insert into raw.events (type, payload) values ('message.created', ${JSON.stringify({ conversationId, userMessageId, assistantMessageId, turn })})`,
  ]);
  outcome.value = { conversationId, userMessageId, assistantMessageId, turn };
  yield { type: "done", category: plan.category, citations, usage, ttfwMs, grounded: groundingAction !== "refused" };
}
