import { randomUUID } from "node:crypto";
import type { Content, FunctionCall, Part } from "@google/genai";
import { sql } from "@/server/infra/db";
import { stream, models, type Usage } from "@/server/llm/gemini";
import { searchKb, type Hit } from "@/server/kb";
import { checkLimits } from "@/server/infra/limits";
import { checkGrounding } from "./grounding";
import { PROMPT_VERSION, SAFE_REFUSAL, SYSTEM_PROMPT, TOOL_DECLARATIONS, TOOLS, type ToolName } from "./prompts";
import { findJobs } from "@/server/jobs";
import { extractResumeText, stripContactDetails, buildProfile } from "@/server/jobs/resume";
import {
  UserFacingError, type AgentStep, type ChatEvent, type Citation, type GroundingAction, type JobCard, type ResumeProfile,
  type Session, type StageUsage,
} from "@/server/types";
import { claimsJobsWithoutData, leaksInstructions, NO_JOBS_RAN, redactOutput, RUN_LIMITS, sanitiseInput } from "./guardrails";

export type ChatInput = { session: Session; conversationId?: string; message: string; file?: File | null; saveProfile: boolean };
export type ChatOutcome = { conversationId: string; userMessageId: string; assistantMessageId: string; turn: number } | null;

const toStage = (u: Usage | StageUsage): StageUsage => ({
  stage: u.stage, model: u.model, inputTokens: u.inputTokens, outputTokens: u.outputTokens,
  thinkingTokens: u.thinkingTokens, costUsd: u.costUsd, latencyMs: u.latencyMs,
});
// The model sometimes writes s3.0-0 for s3-0.
const normId = (i: string) => i.trim().toLowerCase().replace(/^(s\d)\.0-/, "$1-");
const MARKER = /\s?\[((?:s[0-9a-z.]+-\d+)(?:\s*,\s*s[0-9a-z.]+-\d+)*)\]/gi;
// Also drops malformed markers the model sometimes writes ("[s1.1]", "[s3]"), which are never real chunk ids.
const tidy = (t: string) => t.replace(/\s?\[s\d[\d.]*\]/gi, "").replace(/[ \t]+([,.;:!?])/g, "$1").replace(/,([.!?])/g, "$1");
const citedIn = (t: string) => {
  const ids = new Set<string>();
  t.replace(MARKER, (_, x: string) => { x.split(",").forEach((i) => ids.add(normId(i))); return ""; });
  return ids;
};
/** What the model sees of a job: enough to write the intro. The cards (with links) go to the user separately. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// A run must finish inside the 60 s function limit: past this, the costly fact-check retry is skipped.
const RETRY_DEADLINE_MS = 40_000;
const HARD_DEADLINE_MS = 52_000;
const REFUSAL_RE = /don'?t have (that |this )?information/i;
/** The job intro used when the model's own intro fails the fact check: the cards carry the facts. */
const JOBS_FALLBACK = (n: number) => n
  ? "Here are the roles I found on the Alumnx job portal, ranked for you. Open a card to see why it fits and to apply."
  : "I couldn't find matching jobs on the Alumnx job portal right now. Try other keywords, or ask again in a minute.";
const forModel = (jobs: JobCard[]) => jobs.map(({ title, company, location, experience, score, why, matchedSkills, missingSkills }) =>
  ({ title, company, location, experience, score, why, matchedSkills, missingSkills }));

/**
 * Runs one message through the agent: Gemini 3.1 Flash-Lite + one system prompt + four tools.
 * The model decides which tool to call; code runs it and hands back the result, until the model answers
 * (at most RUN_LIMITS.maxToolCalls tool calls). Code then checks the answer against what the tools returned.
 * Yields events for the client; `outcome` is set once the reply is saved.
 */
export async function* runChat(input: ChatInput, outcome: { value: ChatOutcome }): AsyncGenerator<ChatEvent> {
  const t0 = Date.now();
  const { session } = input;
  // Cut before normalising, so a huge field is never processed whole.
  let message = sanitiseInput(input.message.slice(0, RUN_LIMITS.maxMessageChars * 2)).slice(0, RUN_LIMITS.maxMessageChars);
  // The file name reaches the prompt and the database: bounded, and stripped of brackets that could fake a marker or tag.
  const fileName = input.file ? sanitiseInput(input.file.name).replace(/[[\]<>]/g, "").slice(0, 100) || "resume" : "";
  if (!message && input.file) message = "Please analyse my resume and find matching jobs.";
  if (!message) throw new UserFacingError("Please type a message.");
  let conversationId = input.conversationId;
  if (conversationId && !UUID.test(conversationId)) throw new UserFacingError("That conversation was not found.");
  // Limits first: a request that is turned away must not create a conversation row.
  await checkLimits(session.userId, session.role);
  const convRows = conversationId
    ? await sql`select summary from core.conversations where id = ${conversationId} and user_id = ${session.userId}`
    // The title never carries the file name (it can be a person's name); the worker writes a real title later.
    : await sql`insert into core.conversations (user_id, title) values (${session.userId},
        ${(input.file ? "Resume review" : message).slice(0, 60)}) returning id, summary`;
  const conv = convRows[0] as { id?: string; summary: string | null } | undefined;
  if (!conv) throw new UserFacingError("That conversation was not found.");
  conversationId ??= conv.id!;
  const past = input.conversationId
    // Failed replies (error text) are not part of the conversation the model sees.
    ? ((await sql`select role, content from core.messages where conversation_id = ${conversationId}
        and not (meta ? 'error') order by created_at desc limit 8`) as { role: "user" | "assistant"; content: string }[]).reverse()
    : [];

  const userMessageId = randomUUID();
  const assistantMessageId = randomUUID();
  // Promise.resolve runs the Neon query exactly once (its query object re-runs on every await).
  const userSaved = Promise.resolve(sql`insert into core.messages (id, conversation_id, role, content, meta)
    values (${userMessageId}, ${conversationId}, 'user', ${message}, ${JSON.stringify(input.file ? { attachment: fileName } : {})})`);
  userSaved.catch(() => {});
  yield { type: "meta", conversationId, userMessageId, assistantMessageId };

  const ctx = { userId: session.userId, conversationId, messageId: assistantMessageId };
  const usages: StageUsage[] = [];
  const trace: AgentStep[] = [];
  const guardrails: string[] = [];
  const toolsUsed: ToolName[] = [];

  // What the tools returned in this run: the answer may only state facts from these.
  const retrieved = new Map<string, Hit>();
  let jobs: JobCard[] = [];
  let jobsRan = false;
  let profile: ResumeProfile | null = null;
  let resumeText = "";
  let resumeRead = false;
  let ttfwMs = 0;

  // The conversation as the model sees it: recent turns, then this message (with the rolling summary and any attachment).
  const contents: Content[] = past.map((m) => ({ role: m.role === "user" ? "user" : "model", parts: [{ text: m.content.slice(0, 1500) }] }));
  contents.push({ role: "user", parts: [{ text: [
    conv.summary ? `<conversation_summary>${conv.summary}</conversation_summary>` : "",
    input.file ? `[The user attached a resume: ${fileName}]` : "",
    message,
  ].filter(Boolean).join("\n") }] });

  const finished = (tool: string, t: number, detail: string): ChatEvent => {
    const s: AgentStep = { tool, state: "done", ms: Date.now() - t, detail };
    trace.push(s);
    return { type: "step", step: s };
  };

  /** Runs one tool call. Yields progress events; returns what goes back to the model. */
  async function* runTool(call: FunctionCall): AsyncGenerator<ChatEvent, Record<string, unknown>> {
    const name = call.name as ToolName;
    const args = (call.args ?? {}) as Record<string, unknown>;
    const t = Date.now();
    if (!TOOLS.includes(name)) return { error: `Unknown tool ${call.name}.` };
    toolsUsed.push(name);

    if (name === "search_knowledge_base") {
      const query = String(args.query ?? "").slice(0, 300).trim() || message;
      yield { type: "step", step: { tool: name, state: "start", detail: query } };
      yield { type: "status", text: "Searching the Knowledge Base" };
      const r = await searchKb(query, ctx);
      usages.push(toStage(r.usage));
      for (const h of r.hits) retrieved.set(h.id, h);
      yield finished(name, t, `${r.hits.length} chunks for "${query}"`);
      return r.hits.length
        ? { chunks: r.hits.map((h) => ({ id: h.id, section: h.section, text: h.content })) }
        : { chunks: [], note: "Nothing in the Knowledge Base matches. Say you don't have that information." };
    }

    if (name === "get_shown_jobs") {
      yield { type: "step", step: { tool: name, state: "start" } };
      const rows = (await sql`select jobs from core.messages where conversation_id = ${conversationId}
        and role = 'assistant' and jobs is not null order by created_at desc limit 1`) as { jobs: JobCard[] }[];
      jobs = rows[0]?.jobs ?? [];
      jobsRan = true;
      yield finished(name, t, `${jobs.length} jobs from earlier in this chat`);
      return jobs.length ? { jobs: forModel(jobs) } : { jobs: [], note: "No jobs were shown earlier in this chat." };
    }

    // The two job tools
    jobsRan = true;
    if (process.env.JOBS_ENABLED === "false") { guardrails.push("kill_switch_jobs"); return { error: "Job search is switched off for maintenance right now." }; }
    const keywords = name === "find_jobs_by_keyword" ? String(args.keywords ?? "").slice(0, 80).trim() : "";
    if (name === "find_jobs_by_keyword" && !keywords) return { error: "keywords are required." };
    yield { type: "step", step: { tool: name, state: "start", detail: keywords || undefined } };

    if (name === "find_jobs_for_resume") {
      if (input.file && !resumeRead) {
        yield { type: "status", text: "Reading your resume" };
        resumeText = stripContactDetails(await extractResumeText(input.file));
        resumeRead = true;
        guardrails.push("contact_details_removed");
        const r = await buildProfile(resumeText, ctx);
        if (r.usage.model !== "cache") usages.push(r.usage);
        profile = r.profile;
        if (input.saveProfile) {
          await sql`insert into core.profiles (user_id, profile) values (${session.userId}, ${JSON.stringify(profile)})
            on conflict (user_id) do update set profile = excluded.profile, updated_at = now()`;
        }
      } else if (!profile) {
        const rows = (await sql`select profile from core.profiles where user_id = ${session.userId}`) as { profile: ResumeProfile }[];
        profile = rows[0]?.profile ?? null;
      }
      if (!profile) {
        yield finished(name, t, "no resume yet");
        return { jobs: [], note: "No resume yet. Ask the user to attach a PDF or Word resume, or to name a role or skill to search for." };
      }
    }

    yield { type: "status", text: keywords ? `Searching Alumnx jobs for "${keywords}"` : "Finding and ranking jobs on Alumnx" };
    const r = await findJobs(name === "find_jobs_for_resume" ? profile : null, resumeText || profile?.summary || "", ctx, keywords);
    usages.push(...r.usages);
    jobs = r.jobs;
    yield { type: "jobs", jobs, profile: profile ?? undefined };
    yield finished(name, t, `${jobs.length} jobs ranked${keywords ? ` for "${keywords}"` : ""}${r.note ? ` · ${r.note}` : ""}`);
    return {
      ...(name === "find_jobs_for_resume" && profile
        ? { candidate: { headline: profile.headline, yearsExperience: profile.yearsExperience < 0 ? "unknown" : profile.yearsExperience, skills: profile.skills.slice(0, 15) } } : {}),
      ...(keywords ? { searchedFor: keywords, basedOnResume: false } : {}),
      jobs: forModel(jobs),
      ...(r.note ? { note: r.note } : {}),
    };
  }

  /**
   * The agent loop. Streams the answer live when `live`; otherwise only returns it (used for the one retry).
   * Returns the final text with citation markers still in it.
   */
  async function* agent(live: boolean, temperature: number, stage: "agent" | "agent_retry"): AsyncGenerator<ChatEvent, string> {
    for (let call = 1; ; call++) {
      // The function is killed at 60 s and then nothing is saved: stop in time, so the route can save an error reply.
      const left = HARD_DEADLINE_MS - (Date.now() - t0);
      if (left < 5_000) throw new Error("run deadline reached");
      const toolsLeft = toolsUsed.length < RUN_LIMITS.maxToolCalls && usages.length < RUN_LIMITS.maxModelCalls;
      const s = stream({
        stage, model: models.chat(), system: SYSTEM_PROMPT, contents, temperature, ctx, timeoutMs: Math.min(30_000, left),
        tools: toolsLeft ? TOOL_DECLARATIONS : undefined,
        // A resume came with the message: the first step must read it and find jobs.
        forceTools: toolsLeft && input.file && !resumeRead && call === 1 ? ["find_jobs_for_resume"] : undefined,
      });
      let text = "";
      let pending = "";
      for await (const piece of s.chunks) {
        text += piece;
        if (!live) continue;
        pending += piece;
        // Hold back a possibly unfinished [marker]; strip complete ones (their ids are read from `text` later).
        const cut = pending.lastIndexOf("[") > pending.lastIndexOf("]") ? pending.lastIndexOf("[") : pending.length;
        const out = tidy(pending.slice(0, cut).replace(MARKER, ""));
        pending = pending.slice(cut);
        if (out) { if (!ttfwMs) ttfwMs = Date.now() - t0; yield { type: "delta", text: out }; }
      }
      if (live && pending) yield { type: "delta", text: tidy(pending.replace(MARKER, "")) };
      const turn = await s.done;
      usages.push(toStage(turn.usage));
      if (!turn.functionCalls.length) return text;

      // The model called tools: clear any text it wrote first, run the tools, give it the results, go again.
      if (live && text.trim()) yield { type: "replace", text: "" };
      contents.push(turn.content);
      const replies: Part[] = [];
      for (const fc of turn.functionCalls) {
        const response = toolsUsed.length < RUN_LIMITS.maxToolCalls
          ? yield* runTool(fc)
          : { error: "Tool limit reached for this message. Answer with what you have." };
        replies.push({ functionResponse: { id: fc.id, name: fc.name, response } });
      }
      contents.push({ role: "user", parts: replies });
    }
  }

  const answer = yield* agent(true, 0.2, "agent");
  if (!toolsUsed.length) guardrails.push("no_tool_needed");

  // Grounding check: every cited id was returned by a tool in this run, and every number, date and email in the
  // answer appears in the cited chunks (or in the job data or the user's own message).
  // Trusted text besides the cited chunks: job data from the portal (without the model-written "why"), the profile,
  // and the user's own words. The user's words count only in an answer that cites no KB chunk, so "Is the fee
  // 99,999?" cannot make "Yes, 99,999 [s3-0]" pass.
  const jobFacts = JSON.stringify(jobs.map(({ why: _why, ...j }) => j));
  // The profile's years are a bare number; written out so "your 4 years of experience" matches it.
  const years = () => { const y = (profile as ResumeProfile | null)?.yearsExperience; return y !== undefined && y >= 0 ? `${y} years` : ""; };
  const trustedFor = (ids: Set<string>) => `support@alumnx.com\n${ids.size ? "" : message}\n${JSON.stringify(profile ?? {})}\n${years()}\n${jobFacts}`;
  const sources = () => new Map([...retrieved].map(([id, h]) => [id, `${h.section}\n${h.content}`]));
  let cited = citedIn(answer);
  let display = tidy(answer.replace(MARKER, "")).trim();
  let groundingAction: GroundingAction = "pass";
  // An answer written after a KB search must cite a chunk it was given. An uncited answer has no numbers to check and
  // could come from the model's general knowledge, so it fails (unless it says the KB lacks it). Made-up ids don't count.
  const valid = (ids: Set<string>) => new Set([...ids].filter((id) => retrieved.has(id)));
  const uncited = (text: string, ids: Set<string>) =>
    retrieved.size > 0 && !jobsRan && valid(ids).size === 0 && !REFUSAL_RE.test(text);
  /** Why an answer fails the check: missing facts, citations to chunks it was not given, no citation, or no text. */
  const problems = (text: string, ids: Set<string>) => {
    const g = checkGrounding(text, [...ids], sources(), trustedFor(valid(ids)));
    return [...g.missingFacts, ...g.badCitations.map((id) => `unknown source ${id}`),
      ...(uncited(text, ids) ? ["no citation"] : []), ...(text.replace(MARKER, "").trim() ? [] : ["empty answer"])];
  };
  const missingFacts = problems(answer, cited);
  if (missingFacts.length) {
    yield { type: "status", text: "Double-checking the facts" };
    const fallback = jobsRan ? JOBS_FALLBACK(jobs.length) : SAFE_REFUSAL;
    try {
      if (Date.now() - t0 > RETRY_DEADLINE_MS) throw new Error("no time left for a retry");
      contents.push({ role: "model", parts: [{ text: answer || "(no answer)" }] });
      // Job answers have no chunk ids to cite: asking for them makes the model invent markers like [s1.1].
      const how = jobsRan && !retrieved.size
        ? "using only facts written in the job results, with no citation markers"
        : "using only facts written in the tool results, citing their chunk ids,";
      // Keep what is backed: a refusal is only for when nothing is. Names get their own hint, since the usual fix is
      // citing the chunk that mentions them or dropping that sentence, not refusing the whole question.
      const names = missingFacts.filter((f) => f.startsWith("k:")).map((f) => f.slice(2));
      const nameHint = names.length ? ` For ${names.join(", ")}: cite a chunk that mentions it, or leave it out.` : "";
      contents.push({ role: "user", parts: [{ text: `Your answer is not backed by the tool results (${missingFacts.join(", ")}). Answer again ${how} and keep every part that is backed.${nameHint} Say you don't have that information only if nothing in the results answers the question.` }] });
      const again = yield* agent(false, 0, "agent_retry");
      const ids = citedIn(again);
      if (!problems(again, ids).length) { display = tidy(again.replace(MARKER, "")).trim(); cited = valid(ids); groundingAction = "retry_pass"; }
      else { display = fallback; cited = new Set(); groundingAction = "refused"; }
    } catch {
      display = fallback; cited = new Set(); groundingAction = "refused";
    }
    yield { type: "replace", text: display };
  }
  if (groundingAction === "retry_pass") guardrails.push("facts_rewritten");
  if (groundingAction === "refused") guardrails.push("unverified_answer_refused");
  if (usages.length >= RUN_LIMITS.maxModelCalls) guardrails.push("run_limit");
  trace.push({ tool: "verify", state: "done", detail: groundingAction });
  yield { type: "step", step: { tool: "verify", state: "done", detail: groundingAction } };

  // Output guardrail: never show the assistant's own instructions, whatever the user tried.
  if (leaksInstructions(display)) {
    display = SAFE_REFUSAL; cited = new Set(); guardrails.push("instruction_leak_blocked");
    yield { type: "replace", text: display };
  }
  // Output guardrail: no jobs may be presented unless a job tool returned them in this message
  // (also when the tool ran but the portal returned nothing).
  if (claimsJobsWithoutData(display, jobs.length, cited.size > 0)) {
    display = jobsRan ? JOBS_FALLBACK(0) : NO_JOBS_RAN; cited = new Set(); guardrails.push("unbacked_jobs_blocked");
    yield { type: "replace", text: display };
  }
  // Output guardrail: secrets never, and emails or phone numbers only when they came from trusted text.
  const red = redactOutput(display, `${trustedFor(new Set())}\n${[...sources().values()].join("\n")}`);
  if (red.redacted.length) {
    display = red.text; guardrails.push(...new Set(red.redacted.map((x) => `${x}_redacted`)));
    yield { type: "replace", text: display };
  }

  // Save the reply and its event in one transaction (outbox). Question type and sentiment are set by the worker.
  const citations: Citation[] = [...cited].filter((id) => retrieved.has(id)).map((id) => ({ id, section: retrieved.get(id)!.section }));
  const usage = {
    stages: usages,
    totalTokens: usages.reduce((s, u) => s + u.inputTokens + u.outputTokens + u.thinkingTokens, 0),
    totalCostUsd: usages.reduce((s, u) => s + u.costUsd, 0),
  };
  const meta = { usage, ttfwMs, grounded: groundingAction !== "refused", groundingAction, missingFacts, totalMs: Date.now() - t0,
    tools: toolsUsed, model: models.chat(), promptVersion: PROMPT_VERSION, steps: trace, guardrails };
  const turn = Math.floor(past.length / 2) + 1;
  await userSaved;
  await sql.transaction([
    sql`insert into core.messages (id, conversation_id, role, content, citations, jobs, meta)
      values (${assistantMessageId}, ${conversationId}, 'assistant', ${display},
      ${JSON.stringify(citations)}, ${jobs.length ? JSON.stringify(jobs) : null}, ${JSON.stringify(meta)})`,
    sql`update core.conversations set updated_at = now() where id = ${conversationId}`,
    sql`insert into raw.events (type, payload) values ('message.created', ${JSON.stringify({ conversationId, userMessageId, assistantMessageId, turn })})`,
  ]);
  outcome.value = { conversationId, userMessageId, assistantMessageId, turn };
  yield { type: "done", category: "", citations, usage, ttfwMs, grounded: groundingAction !== "refused", groundingAction, guardrails,
    agent: { model: models.chat(), promptVersion: PROMPT_VERSION } };
}
