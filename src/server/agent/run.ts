import { randomUUID } from "node:crypto";
import type { Content } from "@google/genai";
import { sql } from "../db";
import { generate, stream, models, type Usage } from "../llm/gemini";
import { searchKb, kbChunks, type Hit } from "../kb";
import { checkLimits } from "../limits";
import { checkGrounding } from "./grounding";
import {
  PLANNER_SYSTEM, PLAN_SCHEMA, COMPOSER_SYSTEM, SAFE_REFUSAL, type Plan,
} from "./prompts";
import { findJobs } from "../jobs";
import { extractResumeText, stripContactDetails, buildProfile } from "../jobs/resume";
import {
  UserFacingError, type AgentStep, type ChatEvent, type Citation, type GroundingAction, type JobCard, type ResumeProfile,
  type Session, type StageUsage,
} from "../types";
import { claimsJobsWithoutData, leaksInstructions, NO_JOBS_RAN, redactOutput, RUN_LIMITS, sanitiseInput } from "./guardrails";

export type ChatInput = { session: Session; conversationId?: string; message: string; file?: File | null; saveProfile: boolean };
export type ChatOutcome = { conversationId: string; userMessageId: string; assistantMessageId: string; turn: number } | null;

// ADR-014: the day-1 eval chose the whole KB in the prompt (21/24 vs 18/24 facts, faster first word).
const kbMode = () => (process.env.KB_MODE === "hybrid" ? "hybrid" : "whole");
const toStage = (u: Usage | StageUsage): StageUsage => ({
  stage: u.stage, model: u.model, inputTokens: u.inputTokens, outputTokens: u.outputTokens,
  thinkingTokens: u.thinkingTokens, costUsd: u.costUsd, latencyMs: u.latencyMs,
});

/**
 * Reads a model stream into a buffer in the background, so it can start before we know we need it
 * and be replayed (or dropped) once the planner has decided.
 */
function buffered(s: { chunks: AsyncGenerator<string>; done: Promise<Usage> }) {
  const buf: string[] = [];
  let finished = false;
  let error: unknown = null;
  let wake: (() => void) | null = null;
  const ping = () => { const w = wake; wake = null; w?.(); };
  (async () => {
    try { for await (const c of s.chunks) { buf.push(c); ping(); } } catch (e) { error = e; } finally { finished = true; ping(); }
  })();
  async function* drain(): AsyncGenerator<string> {
    let i = 0;
    for (;;) {
      if (i < buf.length) { yield buf[i++]; continue; }
      if (error) throw error;
      if (finished) return;
      await new Promise<void>((r) => { wake = r; });
    }
  }
  return { chunks: drain(), done: s.done };
}
// The model sometimes writes s3.0-0 for s3-0.
const normId = (i: string) => i.trim().toLowerCase().replace(/^(s\d)\.0-/, "$1-");
const MARKER = /\s?\[((?:s[0-9a-z.]+-\d+)(?:\s*,\s*s[0-9a-z.]+-\d+)*)\]/gi;

/** Runs one message through the agent. Yields events for the client; `outcome` is set when it is saved. */
export async function* runChat(input: ChatInput, outcome: { value: ChatOutcome }): AsyncGenerator<ChatEvent> {
  const t0 = Date.now();
  const { session } = input;
  let message = sanitiseInput(input.message).slice(0, RUN_LIMITS.maxMessageChars);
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

  // The composer's input: chat history plus whatever the tools returned.
  const history: Content[] = past.map((m) => ({ role: m.role === "user" ? "user" : "model", parts: [{ text: m.content.slice(0, 1500) }] }));
  const composeInput = (o: { hits: Hit[]; profile: ResumeProfile | null; jobs: JobCard[]; jobsBlock: string; standalone?: string }): Content[] => {
    const blocks = [
      conv?.summary ? `<summary>${conv.summary}</summary>` : "",
      o.hits.length ? `<kb>\n${o.hits.map((h) => `[${h.id}] ${h.section}\n${h.content}`).join("\n\n")}\n</kb>` : "<kb>(nothing retrieved)</kb>",
      o.profile ? `<profile>${JSON.stringify(o.profile)}</profile>` : "",
      o.jobsBlock,
      `Question: ${message}${o.standalone && o.standalone !== message ? `\n(meaning: ${o.standalone})` : ""}`,
    ].filter(Boolean).join("\n\n");
    return [...history, { role: "user", parts: [{ text: blocks }] }];
  };

  // 1. The planning agent decides every route (ADR-016). To keep the first word fast, the composer starts
  //    at the same moment with the whole KB, and its output is held until the plan arrives: used if the
  //    plan needs only the KB (or is small talk / off-topic), cancelled if it needs other tools.
  const allChunks = (): Hit[] => kbChunks().map((c) => ({ ...c, score: 1, vecSim: 1 }));
  const specAbort = new AbortController();
  let spec: ReturnType<typeof buffered> | null = null;
  if (!input.file && kbMode() === "whole") {
    spec = buffered(stream({
      stage: "composer", model: models.chat(), system: COMPOSER_SYSTEM, temperature: 0.3, ctx, signal: specAbort.signal,
      contents: composeInput({ hits: allChunks(), profile: null, jobs: [], jobsBlock: "" }),
    }));
  }
  let speculativeSearch: Promise<Hit[]> | null = null;
  if (kbMode() === "hybrid") {
    speculativeSearch = searchKb(message, ctx).then((r) => { usages.push(toStage(r.usage)); return r.hits; });
    speculativeSearch.catch(() => {});
  }

  let plan: Plan;
  let plannerModel = "";
  let plannerFailed = false;
  const tPlan = Date.now();
  try {
    const recent = past.slice(-4).map((m) => `${m.role}: ${m.content.slice(0, 400)}`).join("\n");
    const r = await generate<Plan>({
      stage: "planner", model: models.fast(), system: PLANNER_SYSTEM, jsonSchema: PLAN_SCHEMA, temperature: 0,
      contents: `attached=${Boolean(input.file)}\n<history>\n${recent}\n</history>\nMessage: ${message}`, ctx, timeoutMs: 6000,
    });
    usages.push(toStage(r.usage));
    plannerModel = r.usage.model;
    plan = { ...r.data, jobQuery: r.data.jobQuery ?? "", steps: (r.data.steps ?? []).slice(0, RUN_LIMITS.maxSteps) };
  } catch {
    // Planner unavailable (timeout or quota): degrade to a KB answer, or read the attached resume.
    plannerFailed = true;
    plan = { category: "programs_curriculum", standaloneQuery: message, jobQuery: "", steps: input.file ? ["analyse_resume", "find_jobs"] : ["search_kb"] };
  }
  // Guardrails on the plan: only known tools (the JSON schema enforces the names), at most 3,
  // analyse_resume only with a file, and an attached file is always read.
  plan.steps = plan.steps.filter((x) => x !== "analyse_resume" || input.file) as Plan["steps"];
  if (input.file && !plan.steps.includes("analyse_resume")) plan.steps = ["analyse_resume", ...plan.steps].slice(0, 3) as Plan["steps"];
  const followUps = (plan.followUps ?? []).map((f) => f.trim()).filter((f) => f && f.length <= 90).slice(0, 3);
  const guardrails: string[] = [];
  if (plannerFailed) guardrails.push("planner_fallback");
  if (plan.category === "out_of_scope") guardrails.push("off_topic_declined");
  yield { type: "plan", plan: { category: plan.category, steps: plan.steps, jobQuery: plan.jobQuery || undefined, followUps,
    model: plannerModel || "fallback", ms: Date.now() - tPlan } };
  const needsTools = plan.steps.some((x) => x !== "search_kb");
  if (spec && needsTools) { specAbort.abort(); spec = null; }

  // 2. Run the tools the agent chose. Each run is reported as a step for the UI's agent trace.
  let hits: Hit[] = [];
  let profile: ResumeProfile | null = null;
  let resumeText = "";
  let jobs: JobCard[] = [];
  let jobsNote = "";
  let jobsAsked = false;
  const trace: AgentStep[] = [];
  const finish = (tool: string, t: number, detail: string): ChatEvent => {
    const step: AgentStep = { tool, state: "done", ms: Date.now() - t, detail };
    trace.push(step);
    return { type: "step", step };
  };
  if (spec) {
    hits = allChunks();
    if (plan.steps.includes("search_kb")) {
      yield { type: "step", step: { tool: "search_kb", state: "start" } };
      yield finish("search_kb", Date.now(), `${hits.length} KB sections in context`);
    }
  } else {
    for (const step of plan.steps) {
      const t = Date.now();
      if (step === "search_kb") {
        yield { type: "step", step: { tool: step, state: "start" } };
        yield { type: "status", text: "Searching the Knowledge Base" };
        if (kbMode() === "whole") {
          hits = allChunks();
        } else {
          hits = (await speculativeSearch) ?? [];
          if (past.length && plan.standaloneQuery && plan.standaloneQuery.toLowerCase() !== message.toLowerCase()) {
            const r = await searchKb(plan.standaloneQuery, ctx);
            usages.push(toStage(r.usage));
            const seen = new Set(hits.map((h) => h.id));
            hits = [...r.hits.filter((h) => !seen.has(h.id)), ...hits].slice(0, 6);
          }
        }
        yield finish(step, t, `${hits.length} KB sections`);
      } else if (step === "analyse_resume" && input.file) {
        yield { type: "step", step: { tool: step, state: "start" } };
        yield { type: "status", text: "Reading your resume" };
        resumeText = stripContactDetails(await extractResumeText(input.file, ctx, usages));
        guardrails.push("contact_details_removed");
        const r = await buildProfile(resumeText, ctx);
        if (r.usage.model !== "cache") usages.push(r.usage);
        profile = r.profile;
        if (input.saveProfile) {
          await sql`insert into core.profiles (user_id, profile) values (${session.userId}, ${JSON.stringify(profile)})
            on conflict (user_id) do update set profile = excluded.profile, updated_at = now()`;
        }
        yield finish(step, t, `${profile.headline} · ${profile.yearsExperience} yrs · ${profile.skills.length} skills${r.usage.model === "cache" ? " · cached" : ""}`);
      } else if (step === "get_profile") {
        yield { type: "step", step: { tool: step, state: "start" } };
        const rows = (await sql`select profile from core.profiles where user_id = ${session.userId}`) as { profile: ResumeProfile }[];
        profile = rows[0]?.profile ?? null;
        yield finish(step, t, profile ? profile.headline : "no saved profile");
      } else if (step === "recall_jobs") {
        yield { type: "step", step: { tool: step, state: "start" } };
        jobsAsked = true;
        const rows = (await sql`select jobs from core.messages where conversation_id = ${conversationId}
          and role = 'assistant' and jobs is not null order by created_at desc limit 1`) as { jobs: JobCard[] }[];
        jobs = rows[0]?.jobs ?? [];
        if (!jobs.length) jobsNote = "No jobs were shown earlier in this chat.";
        yield finish(step, t, `${jobs.length} jobs from earlier in this chat`);
      } else if (step === "find_jobs") {
        jobsAsked = true;
        if (!profile && !plan.jobQuery.trim()) continue; // the composer asks for a resume or a keyword
        if (process.env.JOBS_ENABLED === "false") { jobsNote = "Job search is switched off for maintenance right now."; guardrails.push("kill_switch_jobs"); continue; }
        yield { type: "step", step: { tool: step, state: "start", detail: plan.jobQuery || undefined } };
        yield { type: "status", text: plan.jobQuery ? `Searching Alumnx jobs for "${plan.jobQuery}"` : "Finding and ranking jobs on Alumnx" };
        const r = await findJobs(profile, resumeText || profile?.summary || "", ctx, plan.jobQuery);
        usages.push(...r.usages);
        jobs = r.jobs;
        jobsNote = r.note ?? "";
        yield { type: "jobs", jobs, profile: profile ?? undefined };
        yield finish(step, t, `${jobs.length} jobs ranked${plan.jobQuery ? ` for "${plan.jobQuery}"` : ""}${jobsNote ? ` · ${jobsNote}` : ""}`);
      }
    }
  }

  // 3. Compose and stream the reply.
  const tCompose = Date.now();
  yield { type: "step", step: { tool: "compose", state: "start" } };
  let answer = "";
  let ttfwMs = 0;
  const cited = new Set<string>();
  const usesKb = hits.length > 0;
  {
    const jobsBlock = !jobsAsked ? "" : `<jobs>${
      jobs.length ? JSON.stringify(jobs.map(({ title, company, location, experience, score, stretch, why, matchedSkills, missingSkills }) =>
        ({ title, company, location, experience, score, stretch, why, matchedSkills, missingSkills })))
      : !profile && !plan.jobQuery ? "(no resume yet: ask the user to attach a PDF or Word resume, or name a role or skill)"
      : "(no matching jobs found)"
    }${plan.jobQuery ? `\nsearched for: ${plan.jobQuery}` : ""}${jobsNote ? `\nnote: ${jobsNote}` : ""}</jobs>`;
    const speculative = Boolean(spec);
    const s = spec ?? stream({
      stage: "composer", model: models.chat(), system: COMPOSER_SYSTEM, temperature: 0.3, ctx,
      contents: composeInput({ hits, profile, jobs, jobsBlock, standalone: plan.standaloneQuery }),
    });
    let pending = "";
    const emit = (final: boolean) => {
      // Hold back a possibly unfinished [marker], strip complete ones, collect their ids.
      const cut = final ? pending.length : (pending.lastIndexOf("[") > pending.lastIndexOf("]") ? pending.lastIndexOf("[") : pending.length);
      let out = pending.slice(0, cut);
      pending = pending.slice(cut);
      out = out.replace(MARKER, (_, ids: string) => { ids.split(",").forEach((i) => cited.add(normId(i))); return ""; });
      return out.replace(/[ \t]+([,.;:!?])/g, "$1").replace(/,([.!?])/g, "$1");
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
    const u = await s.done;
    usages.push(toStage(u));
    yield finish("compose", speculative ? t0 : tCompose, `${u.model} · ${u.outputTokens} tokens${speculative ? " · started in parallel with the planner" : ""}`);
  }

  // Grounding check (ADR-012)
  let grounded = true;
  let groundingAction: GroundingAction = "skipped";
  let missingFacts: string[] = [];
  const retrieved = new Map(hits.map((h) => [h.id, `${h.section}\n${h.content}`]));
  const trusted = `support@alumnx.com\n${message}\n${JSON.stringify(profile ?? {})}\n${JSON.stringify(jobs)}`;
  let display = answer.replace(MARKER, "").replace(/\s+([,.;:!?])/g, "$1").replace(/,([.!?])/g, "$1").trim();
  if (usesKb || plan.steps.includes("find_jobs")) {
    const g = checkGrounding(answer, [...cited], retrieved, trusted);
    grounded = g.ok;
    missingFacts = [...g.missingFacts, ...g.badCitations];
    groundingAction = "pass";
    if (!g.ok && usages.length >= RUN_LIMITS.maxModelCalls) {
      display = SAFE_REFUSAL; cited.clear(); groundingAction = "refused"; guardrails.push("run_limit");
      yield { type: "replace", text: display };
    } else if (!g.ok) {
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

  if (groundingAction === "retry_pass") guardrails.push("facts_rewritten");
  if (groundingAction === "refused") guardrails.push("unverified_answer_refused");
  trace.push({ tool: "verify", state: "done", detail: groundingAction });
  yield { type: "step", step: { tool: "verify", state: "done", detail: groundingAction } };
  // Output guardrail: never show the assistant's own instructions, whatever the user tried.
  if (leaksInstructions(display)) {
    display = SAFE_REFUSAL; cited.clear(); guardrails.push("instruction_leak_blocked");
    yield { type: "replace", text: display };
  }

  // Output guardrail: no jobs may be presented unless a job tool returned them in this run.
  if (claimsJobsWithoutData(display, jobs.length, cited.size > 0)) {
    display = NO_JOBS_RAN; cited.clear(); guardrails.push("unbacked_jobs_blocked");
    yield { type: "replace", text: display };
  }

  // Output guardrail: secrets never, and emails or phone numbers only when they came from trusted text.
  const red = redactOutput(display, `${trusted}\n${[...retrieved.values()].join("\n")}`);
  if (red.redacted.length) {
    display = red.text; guardrails.push(...new Set(red.redacted.map((x) => `${x}_redacted`)));
    yield { type: "replace", text: display };
  }

  // Save the reply and its event in one transaction (outbox)
  const citations: Citation[] = [...cited].filter((id) => retrieved.has(id))
    .map((id) => ({ id, section: hits.find((h) => h.id === id)!.section }));
  const usage = {
    stages: usages,
    totalTokens: usages.reduce((s, u) => s + u.inputTokens + u.outputTokens + u.thinkingTokens, 0),
    totalCostUsd: usages.reduce((s, u) => s + u.costUsd, 0),
  };
  const meta = { usage, ttfwMs, grounded, groundingAction, missingFacts, kbMode: kbMode(), totalMs: Date.now() - t0,
    plan: { category: plan.category, steps: plan.steps, jobQuery: plan.jobQuery || undefined, followUps, model: plannerModel || "fallback" },
    steps: trace, followUps, guardrails };
  const turn = Math.floor(past.length / 2) + 1;
  await userSaved;
  await sql.transaction([
    sql`insert into core.messages (id, conversation_id, role, content, category, citations, jobs, meta)
      values (${assistantMessageId}, ${conversationId}, 'assistant', ${display}, ${plan.category},
      ${JSON.stringify(citations)}, ${jobs.length ? JSON.stringify(jobs) : null}, ${JSON.stringify(meta)})`,
    sql`update core.conversations set updated_at = now() where id = ${conversationId}`,
    // AI-evaluated sentiment comes from the planner's own read of the message (one call fewer per message).
    ...(plan.sentiment && plannerModel ? [sql`insert into core.sentiment (message_id, label, confidence, model)
      values (${userMessageId}, ${plan.sentiment}, ${Math.min(1, Math.max(0, plan.sentimentConfidence ?? 0.5))}, ${plannerModel})
      on conflict (message_id) do nothing`] : []),
    sql`insert into raw.events (type, payload) values ('message.created', ${JSON.stringify({ conversationId, userMessageId, assistantMessageId, turn })})`,
  ]);
  outcome.value = { conversationId, userMessageId, assistantMessageId, turn };
  yield { type: "done", category: plan.category, citations, usage, ttfwMs, grounded: groundingAction !== "refused", groundingAction, followUps, guardrails };
}
