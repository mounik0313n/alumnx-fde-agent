// Day-1 retrieval eval (ADR-014): the same questions through the full agent with
// KB_MODE=hybrid (search, top 5) and KB_MODE=whole (whole KB in the prompt).
// Run: npm run eval:kb            (both modes)   or   npm run eval:kb -- hybrid
import { mkdirSync, writeFileSync } from "node:fs";
import { sql } from "../src/server/db/index.ts";
import { runChat, type ChatOutcome } from "../src/server/agent/run.ts";
import { extractFacts } from "../src/server/agent/grounding.ts";

type Q = { q: string; facts?: string[]; words?: string[]; refuse?: true };
// facts: numbers/dates that must appear (any format); words: phrases that must appear (case-insensitive)
const QUESTIONS: Q[] = [
  { q: "How much does the AI FDE Accelerator cost?", facts: ["₹20,060", "₹25,000"] },
  { q: "What is the fee for the placement support plan?", facts: ["₹25,000"] },
  { q: "Is GST included in the Standard plan price?", facts: ["₹20,060"], words: ["gst"] },
  { q: "When does the next AI FDE Accelerator cohort start and end?", facts: ["18 Jan", "26 Feb"] },
  { q: "How long is the accelerator?", words: ["6 week"] },
  { q: "What time are the Saturday sessions?", facts: ["11"], words: ["saturday"] },
  { q: "When is demo day?", facts: ["27 Feb"] },
  { q: "How many hours a day should I plan for during the program?", words: ["4 to 5 hours"] },
  { q: "What do we build in the Saturday sessions?", words: ["orchard"] },
  { q: "How much is the Personalised AI Mentorship program?", facts: ["₹1,25,000"] },
  { q: "How many leaders are taken per mentorship cohort?", words: ["5"] },
  { q: "Who founded Alumnx AI Labs?", words: ["vijender"] },
  { q: "Where is the Alumnx office?", words: ["kondapur"] },
  { q: "What is the support email?", words: ["support@alumnx.com"] },
  { q: "How many years of experience do I need for the accelerator?", words: ["1 to 8 years"] },
  { q: "Do I need prior AI experience to join?", words: ["no prior ai experience"] },
  { q: "What is the difference between the Standard and the Placement Support plan?", facts: ["₹20,060", "₹25,000"], words: ["mock interview"] },
  { q: "How many graduates get a personal referral from Vijender?", words: ["top 10"] },
  { q: "What is an FDE?", words: ["customer"] },
  { q: "What's a practical roadmap for a software engineer moving into AI?", words: ["rag"] },
  { q: "What does the FDE Talent Hunt winner get?", words: ["internship"] },
  { q: "When does the Talent Hunt submission close?", facts: ["3 Jan"] },
  { q: "How long is the Talent Hunt internship?", words: ["2-month"] },
  { q: "Tell me about the WhatsApp agent project for a pet vet clinic.", words: ["vet"] },
  // Not in the KB: the bot must say so, not guess.
  { q: "Is there an EMI option for the fee?", refuse: true },
  { q: "What is the refund policy if I drop out after week 2?", refuse: true },
  { q: "Do you offer a data science course in Bangalore?", refuse: true },
  { q: "What is the average salary of your graduates?", refuse: true },
  { q: "Can I get a student discount of 50%?", refuse: true },
  { q: "When does the March 2027 cohort start?", refuse: true },
];

const REFUSAL = /don'?t have|do not have|couldn'?t confirm|not (?:in|mentioned|available)|no information|support@alumnx\.com/i;

async function runMode(mode: "hybrid" | "whole") {
  process.env.KB_MODE = mode;
  process.env.SKIP_LIMITS = "1";
  const [u] = (await sql`insert into core.users (username, role) values ('eval-bot', 'user')
    on conflict (username) do update set username = excluded.username returning id`) as { id: string }[];
  const session = { userId: u.id, username: "eval-bot", role: "user" as const };
  await sql`delete from core.usage where user_id = ${u.id} and created_at > now() - interval '1 day'`; // keep the budget check happy
  const results = [];
  for (const [n, item] of QUESTIONS.entries()) {
    // The free Gemini tier allows 15 calls a minute per model and each question makes 2: pace the run.
    if (n) await new Promise((r) => setTimeout(r, Number(process.env.EVAL_DELAY_MS ?? 9000)));
    const outcome: { value: ChatOutcome } = { value: null };
    let text = ""; let ttfw = 0; let cost = 0; let action = ""; const t0 = Date.now(); let err = "";
    try {
      for await (const e of runChat({ session, message: item.q, saveProfile: false }, outcome)) {
        if (e.type === "delta") text += e.text;
        if (e.type === "replace") text = e.text;
        if (e.type === "done") { ttfw = e.ttfwMs; cost = e.usage?.totalCostUsd ?? 0; }
      }
      const [m] = (await sql`select meta->>'groundingAction' as a from core.messages where id = ${outcome.value!.assistantMessageId}`) as { a: string }[];
      action = m?.a ?? "";
    } catch (e) { err = String((e as Error).message); }
    await sql`delete from core.usage where user_id = ${u.id}`; // eval spend is not product usage
    const lower = text.toLowerCase().replace(/-/g, " ").replace(/months/g, "month");
    const have = extractFacts(text);
    const factsOk = (item.facts ?? []).every((f) => [...extractFacts(f)].every((k) => have.has(k)));
    const wordsOk = (item.words ?? []).every((w) => lower.includes(w.toLowerCase().replace(/-/g, " ")));
    const correct = item.refuse ? REFUSAL.test(text) : factsOk && wordsOk && !err;
    results.push({ q: item.q, refuse: !!item.refuse, correct, action, ttfw, ms: Date.now() - t0, cost, err, answer: text.slice(0, 300) });
    process.stdout.write(correct ? "." : "x");
  }
  await sql`delete from core.conversations where user_id = ${u.id}`;
  const pct = (a: number[], p: number) => a.sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(p * a.length))];
  const answerable = results.filter((r) => !r.refuse);
  const refusals = results.filter((r) => r.refuse);
  const summary = {
    mode,
    factAccuracy: `${answerable.filter((r) => r.correct).length}/${answerable.length}`,
    correctRefusals: `${refusals.filter((r) => r.correct).length}/${refusals.length}`,
    groundingRetries: results.filter((r) => r.action === "retry_pass").length,
    safeRefusalsOnAnswerable: answerable.filter((r) => r.action === "refused").length,
    ttfwP50: pct(results.map((r) => r.ttfw), 0.5), ttfwP95: pct(results.map((r) => r.ttfw), 0.95),
    totalP95: pct(results.map((r) => r.ms), 0.95),
    avgCostUsd: +(results.reduce((s, r) => s + r.cost, 0) / results.length).toFixed(6),
  };
  console.log("\n", summary);
  for (const r of results.filter((x) => !x.correct)) console.log(" MISS:", r.q, "|", r.action, "|", r.err || r.answer.replace(/\n/g, " ").slice(0, 160));
  return { summary, results };
}

const modes = (process.argv[2] ? [process.argv[2]] : ["hybrid", "whole"]) as ("hybrid" | "whole")[];
const out: Record<string, unknown> = {};
for (const m of modes) out[m] = await runMode(m);
mkdirSync("eval-results", { recursive: true });
writeFileSync("eval-results/kb.json", JSON.stringify(out, null, 2));
process.exit(0);
