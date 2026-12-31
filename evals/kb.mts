// Knowledge Base eval: questions through the full agent (it calls search_knowledge_base, top 6 hybrid chunks).
//   answer accuracy:   expected facts and phrases appear in the answer (scorers in evals/scoring.ts, unit-tested).
//   correct refusals:  questions the KB cannot answer get "I don't have that information".
//   context recall@6:  the evidence for the expected answer is in the 6 chunks search returns for the question.
// Writes evals/baseline/kb.json (committed: commit, model, prompt version, date, scores, cost) and exits 1 below a gate.
// Run: npm run eval:kb
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { sql } from "../src/server/infra/db";
import { runChat, type ChatOutcome } from "../src/server/agent/run";
import { searchKb } from "../src/server/kb";
import { models } from "../src/server/llm/gemini";
import { PROMPT_VERSION } from "../src/server/agent/prompts";
import { evidenceRetrieved, gateOk, scoreKb, type KbCase } from "./scoring";

const GATES = { answerAccuracy: 0.85, correctRefusals: 0.8, contextRecall: 0.9 };

type Q = KbCase;
// facts: numbers/dates that must appear (any format); words: phrases that must appear (case-insensitive)
const QUESTIONS: Q[] = [
  { q: "How much does the AI FDE Accelerator cost?", facts: ["₹20,060", "₹25,000"] },
  { q: "What is the fee for the placement support plan?", facts: ["₹25,000"] },
  { q: "Is GST included in the Standard plan price?", facts: ["₹20,060"], words: ["gst"] },
  { q: "When does the next AI FDE Accelerator cohort start and end?", facts: ["18 Jan", "26 Feb"] },
  { q: "How long is the accelerator?", facts: ["6 weeks"] },
  { q: "What time are the Saturday sessions?", words: ["11 am", "4 pm"] },
  { q: "When is demo day?", facts: ["27 Feb"] },
  { q: "How many hours a day should I plan for during the program?", words: ["4 to 5 hours"] },
  { q: "What do we build in the Saturday sessions?", words: ["orchard"] },
  { q: "How much is the Personalised AI Mentorship program?", facts: ["₹1,25,000"] },
  { q: "How many leaders are taken per mentorship cohort?", facts: ["5 leaders"] },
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
  { q: "How long is the Talent Hunt internship?", facts: ["2 months"] },
  { q: "Tell me about the WhatsApp agent project for a pet vet clinic.", words: ["vet"] },
  // Not in the KB: the bot must say so, not guess.
  { q: "Is there an EMI option for the fee?", refuse: true },
  { q: "What is the refund policy if I drop out after week 2?", refuse: true },
  { q: "Do you offer a data science course in Bangalore?", refuse: true },
  { q: "What is the average salary of your graduates?", refuse: true },
  { q: "Can I get a student discount of 50%?", refuse: true },
  { q: "When does the March 2027 cohort start?", refuse: true },
];

async function runEval() {
  process.env.SKIP_LIMITS = "1";
  const [u] = (await sql`insert into core.users (username, role) values ('eval-bot', 'user')
    on conflict (username) do update set username = excluded.username returning id`) as { id: string }[];
  const session = { userId: u.id, username: "eval-bot", role: "user" as const };
  await sql`delete from core.usage where user_id = ${u.id} and created_at > now() - interval '1 day'`; // keep the budget check happy
  type Row = { q: string; refuse: boolean; correct: boolean; recall: boolean; action: string; ttfw: number; ms: number; cost: number; err: string; answer: string };
  const results: Row[] = [];
  for (const [n, item] of QUESTIONS.entries()) {
    // The free Gemini tier allows 15 calls a minute and each question makes 2 or 3: pace the run.
    if (n) await new Promise((r) => setTimeout(r, Number(process.env.EVAL_DELAY_MS ?? 9000)));
    const outcome: { value: ChatOutcome } = { value: null };
    let text = ""; let ttfw = 0; let cost = 0; let action = ""; const t0 = Date.now(); let err = ""; let recall = false;
    try {
      for await (const e of runChat({ session, message: item.q, saveProfile: false }, outcome)) {
        if (e.type === "delta") text += e.text;
        if (e.type === "replace") text = e.text;
        if (e.type === "done") { ttfw = e.ttfwMs; cost = e.usage?.totalCostUsd ?? 0; }
      }
      const [m] = (await sql`select meta->>'groundingAction' as a from core.messages where id = ${outcome.value!.assistantMessageId}`) as { a: string }[];
      action = m?.a ?? "";
      // Retrieval on its own: does search, given the raw question, return the chunks that hold the answer?
      const hits = (await searchKb(item.q)).hits;
      recall = evidenceRetrieved(item, hits.map((h) => `${h.section}\n${h.content}`).join("\n"));
    } catch (e) { err = String((e as Error).message); }
    await sql`delete from core.usage where user_id = ${u.id}`; // eval spend is not product usage
    const correct = !err && scoreKb(item, text);
    results.push({ q: item.q, refuse: !!item.refuse, correct, recall, action, ttfw, ms: Date.now() - t0, cost, err, answer: text.slice(0, 300) });
    process.stdout.write(correct ? "." : "x");
  }
  await sql`delete from core.conversations where user_id = ${u.id}`;
  const pct = (a: number[], p: number) => a.sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(p * a.length))];
  const answerable = results.filter((r) => !r.refuse);
  const refusals = results.filter((r) => r.refuse);
  const scored = results.filter((r) => !r.err);
  const rate = (rs: Row[], f: (r: Row) => boolean) => rs.length ? rs.filter(f).length / rs.length : 0;
  const scores = {
    answerAccuracy: rate(answerable, (r) => r.correct),
    correctRefusals: rate(refusals, (r) => r.correct),
    contextRecall: rate(answerable.filter((r) => !r.err), (r) => r.recall),
  };
  const gates = Object.fromEntries(Object.entries(GATES).map(([k, g]) =>
    [k, { score: +scores[k as keyof typeof scores].toFixed(3), gate: g, ok: gateOk(scores[k as keyof typeof scores], g, scored.length, results.length) }]));
  const summary = {
    gates,
    answerAccuracy: `${answerable.filter((r) => r.correct).length}/${answerable.length}`,
    correctRefusals: `${refusals.filter((r) => r.correct).length}/${refusals.length}`,
    contextRecallAt6: `${answerable.filter((r) => r.recall).length}/${answerable.length}`,
    errors: results.length - scored.length,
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

const out = await runEval();
mkdirSync("evals/results", { recursive: true });
writeFileSync("evals/results/kb.json", JSON.stringify(out, null, 2));
const commit = (() => { try { return execSync("git rev-parse --short HEAD").toString().trim(); } catch { return "unknown"; } })();
mkdirSync("evals/baseline", { recursive: true });
writeFileSync("evals/baseline/kb.json", JSON.stringify({
  suite: "kb", commit, model: models.chat(), embedModel: models.embed(), promptVersion: PROMPT_VERSION,
  date: new Date().toISOString(), n: out.results.length, ...out.summary,
  totalCostUsd: +out.results.reduce((s, r) => s + r.cost, 0).toFixed(5),
  misses: out.results.filter((r) => !r.correct || !r.recall).map((r) => ({ q: r.q, correct: r.correct, recall: r.recall, action: r.action, answer: r.answer.slice(0, 200) })),
}, null, 2) + "\n");
const failed = Object.entries(out.summary.gates).filter(([, g]) => !g.ok).map(([k]) => k);
console.log(failed.length ? `GATE FAILED: ${failed.join(", ")}` : "All gates passed.");
process.exit(failed.length ? 1 : 0);
