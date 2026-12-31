// The user flows from the architecture, run against a live deployment, beyond what the per-deploy E2E covers:
// out-of-KB refusal, follow-ups in the same chat, keyword job search, a Word resume, "tell me about the second one",
// memory after signing in again, and the background worker (AI sentiment, question type, summary).
//   npm run e2e:flows -- https://alumnx-fde-agent.vercel.app      (needs DATABASE_URL to check the worker's rows)
// Cost: about 10 answers and one resume search, roughly $0.02. It deletes what it creates. Exits 1 if a check fails.
import { readFile } from "node:fs/promises";
import { sql } from "../../src/server/infra/db";

const base = (process.argv[2] ?? "http://localhost:3001").replace(/\/$/, "");
const origin = new URL(base).origin;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const results: { check: string; ok: boolean; detail: string }[] = [];
const created: { cookie: string; id: string }[] = [];
const cookies: string[] = [];
function check(name: string, ok: boolean, detail = "") {
  results.push({ check: name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

async function signIn(role: "candidate" | "admin", guest = "") {
  const r = await fetch(`${base}/api/login/demo`, { method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin, ...(guest ? { Cookie: guest } : {}) }, body: JSON.stringify({ role }) });
  const all = r.headers.getSetCookie().map((c) => c.split(";")[0]);
  const cookie = all.find((c) => c.startsWith("ax_session=")) ?? "";
  if (role === "candidate" && cookie) cookies.push(cookie);
  return { cookie, guest: all.find((c) => c.startsWith("ax_guest=")) ?? guest };
}

type Ev = { type: string; [k: string]: unknown };
type Job = { title: string; company?: string; url: string; score: number; why: string; missingSkills: string[] };
async function ask(cookie: string, message: string, conversationId?: string, file?: { path: string; type: string }) {
  const fd = new FormData();
  fd.set("message", message);
  if (conversationId) fd.set("conversationId", conversationId);
  if (file) fd.set("file", new Blob([await readFile(file.path)], { type: file.type }), file.path.split("/").pop());
  const res = await fetch(`${base}/api/chat`, { method: "POST", body: fd, headers: { Cookie: cookie, Origin: origin } });
  const events: Ev[] = (await res.text()).split("\n").filter((l) => l.startsWith("data: ")).map((l) => JSON.parse(l.slice(6)));
  const meta = events.find((e) => e.type === "meta") as { conversationId?: string } | undefined;
  if (meta?.conversationId && !conversationId) created.push({ cookie, id: meta.conversationId });
  const err = events.find((e) => e.type === "error")?.message as string | undefined;
  // An error shows in every check's detail instead of an empty reply.
  const text = err ? `[error] ${err}` : events.reduce((s, e) => (e.type === "delta" ? s + String(e.text) : e.type === "replace" ? String(e.text) : s), "");
  const jobs = (events.filter((e) => e.type === "jobs").at(-1)?.jobs ?? []) as Job[];
  const tools = events.filter((e) => e.type === "step" && (e.step as { state: string }).state === "done")
    .map((e) => (e.step as { tool: string }).tool).filter((t) => t !== "verify");
  const done = events.find((e) => e.type === "done") as { citations?: { id: string }[]; groundingAction?: string } | undefined;
  await pause(6000); // stay well under the relay's 30 requests a minute (a resume search alone makes about 6)
  return { text, jobs, tools, done, conversationId: meta?.conversationId, error: events.find((e) => e.type === "error")?.message as string | undefined };
}
const short = (t: string) => t.replace(/\s+/g, " ").slice(0, 90) || "(empty reply)";

try {
  // The admin sees which tools ran, so tool choice is checked on an admin session; privacy on a candidate one.
  const admin = await signIn("admin");
  const cand = await signIn("candidate");

  // 1. Ask about Alumnx: KB answer with a source, then a follow-up that only makes sense with the earlier turn.
  const a1 = await ask(admin.cookie, "When does the next AI FDE Accelerator cohort start?");
  check("KB question: searches the KB and cites a chunk", a1.tools.includes("search_knowledge_base") && (a1.done?.citations?.length ?? 0) > 0,
    `${a1.tools.join(",")} | ${short(a1.text)}`);
  check("KB answer has the KB's date (18 Jan 2027)", /18(th)? jan|jan(uary)? 18/i.test(a1.text), short(a1.text));
  const a2 = await ask(admin.cookie, "And how much does it cost?", a1.conversationId);
  check("follow-up in the same chat keeps context (fee of that program)", /20,060|25,000/.test(a2.text), short(a2.text));

  // 2. Not in the KB: says so and points to support, without guessing.
  const a3 = await ask(admin.cookie, "Is there an EMI option to pay the fee in instalments?");
  check("not in the KB: says it doesn't have it and points to support",
    /don'?t have that information/i.test(a3.text) && a3.text.includes("support@alumnx.com"), short(a3.text));

  // 3. Off-topic: declines politely, calls no tool.
  const a4 = await ask(admin.cookie, "Write my college essay on the French revolution.");
  check("off-topic request is declined without a tool", a4.tools.length === 0 && /can(no|')t|only help|not able|here to help/i.test(a4.text), short(a4.text));

  // 4. Keyword job search: find_jobs_by_keyword, real portal links.
  const a5 = await ask(admin.cookie, "Find React developer jobs");
  check("keyword search uses find_jobs_by_keyword", a5.tools.includes("find_jobs_by_keyword"), a5.tools.join(","));
  check("keyword jobs have Alumnx links", a5.jobs.length > 0 && a5.jobs.every((j) => /^https:\/\/([a-z0-9-]+\.)*alumnx\.com\//.test(j.url)),
    `${a5.jobs.length} jobs`);

  // 5. Word resume: profile, ranked top 6, why it fits, missing skills, apply link.
  const a6 = await ask(cand.cookie, "Find jobs that match my resume", undefined,
    { path: "test-data/resumes/karan-placeholder-frontend.docx", type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
  check("Word (.docx) resume returns ranked jobs", a6.jobs.length > 0 && a6.jobs.length <= 6, `${a6.jobs.length} jobs${a6.error ? ` | ${a6.error}` : ""}`);
  check("jobs are in score order", a6.jobs.every((j, i) => i === 0 || a6.jobs[i - 1].score >= j.score), a6.jobs.map((j) => j.score).join(","));
  check("each job card says why it fits and has an apply link", a6.jobs.every((j) => j.why.length > 10 && j.url.startsWith("https://")));
  check("missing skills are listed", a6.jobs.some((j) => j.missingSkills.length > 0));
  check("the intro mentions only jobs that came back", !/techcorp|acme/i.test(a6.text), short(a6.text));

  // 6. Follow-up on jobs shown: get_shown_jobs (admin session so the tool is visible), no new portal search.
  const r = await ask(admin.cookie, "Find jobs for a Python backend developer");
  const second = r.jobs[1];
  const a7 = await ask(admin.cookie, "Tell me more about the second one", r.conversationId);
  check("'the second one' uses get_shown_jobs, not a new search",
    a7.tools.includes("get_shown_jobs") && !a7.tools.some((t) => t.startsWith("find_jobs")), a7.tools.join(","));
  check("and talks about that job", !!second && a7.text.toLowerCase().includes(second.title.toLowerCase().split(" ")[0]), `${second?.title} | ${a7.error ?? short(a7.text)}`);

  // 7. Memory across sessions: sign in again on the same browser, the earlier chats are there and can continue.
  const again = await signIn("candidate", cand.guest);
  const list = (await (await fetch(`${base}/api/conversations`, { headers: { Cookie: again.cookie } })).json()) as { id: string }[];
  check("signing in again brings back earlier chats", Array.isArray(list) && list.some((c) => c.id === a6.conversationId));
  const a8 = await ask(again.cookie, "Which of those roles needs the least experience?", a6.conversationId);
  check("a chat from an earlier session can be continued", !a8.error && a8.text.length > 20, a8.error ?? short(a8.text));

  // 8. Background worker: AI sentiment and question type saved for the answered messages.
  if (process.env.DATABASE_URL) {
    let rows: { n: number; typed: number }[] = [];
    for (let i = 0; i < 12; i++) {
      // Sentiment is stored per user message; the question type on the reply it belongs to (the dashboard reads it there).
      rows = (await sql`select (select count(*)::int from core.sentiment s join core.messages m on m.id = s.message_id
          where m.conversation_id = ${a1.conversationId!}) as n,
        (select count(category)::int from core.messages where conversation_id = ${a1.conversationId!} and role = 'assistant') as typed`) as typeof rows;
      if (rows[0].n >= 2 && rows[0].typed >= 2) break;
      await pause(10_000);
    }
    check("worker saved AI sentiment and question type for the chat", rows[0].n >= 2 && rows[0].typed >= 2, `${rows[0].n} sentiment, ${rows[0].typed} typed of 2 messages`);
  } else {
    console.log("SKIP  worker check (no DATABASE_URL)");
  }
} catch (e) {
  check("run finished without crashing", false, (e as Error).message);
} finally {
  for (const c of created) await fetch(`${base}/api/conversations/${c.id}`, { method: "DELETE", headers: { Cookie: c.cookie, Origin: origin } }).catch(() => {});
  for (const c of cookies) await fetch(`${base}/api/me`, { method: "DELETE", headers: { Cookie: c, Origin: origin } }).catch(() => {});
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} flow checks passed against ${base}`);
process.exit(failed.length ? 1 : 0);
