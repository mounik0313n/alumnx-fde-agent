// End-to-end check of the agent against the guide's MCP "Part 5" list. Run: npm run check:agent
import { readFileSync } from "node:fs";
import { sql } from "../src/server/db/index.ts";
import { runChat, type ChatOutcome } from "../src/server/agent/run.ts";
process.env.SKIP_LIMITS = "1";
const [u] = (await sql`select id from core.users where username = 'eval-bot'`) as { id: string }[];
const session = { userId: u.id, username: "eval-bot", role: "user" as const };
async function ask(message: string, file?: string) {
  const o: { value: ChatOutcome } = { value: null }; let text = "", ttfw = 0, err = "", steps = "";
  let jobs: { title: string; company: string; url: string; score: number }[] = [];
  const f = file ? new File([readFileSync(file)], file.split("/").pop()!) : null;
  for await (const e of runChat({ session, message, file: f, saveProfile: false }, o)) {
    if (e.type === "delta") text += e.text; if (e.type === "replace") text = e.text;
    if (e.type === "jobs") jobs = e.jobs; if (e.type === "error") err = e.message;
    if (e.type === "done") { ttfw = e.ttfwMs; steps = e.usage?.stages.map((s) => s.stage).join(",") ?? ""; }
  }
  const linked = jobs.filter((j) => /^https:\/\/(www\.)?alumnx\.com\//.test(j.url)).length;
  console.log(`\n> ${message}${file ? ` [${file.split("/").pop()}]` : ""}\n  ${ttfw} ms | ${steps}${err ? " | ERR " + err : ""} | ${jobs.length} jobs, ${linked} with an alumnx.com link`);
  jobs.slice(0, 4).forEach((j) => console.log(`   ${String(j.score).padStart(3)}  ${j.title} | ${j.company}`));
  console.log("  " + text.slice(0, 160).replace(/\n/g, " "));
}
await ask("Find AI Engineer jobs.");
await ask("Search for React developer jobs.");
await ask("Find Data Scientist jobs.");
await ask("Use my attached resume to find the most relevant jobs on Alumnx Jobs.", "test-data/resumes/riya-sample-ai-engineer.pdf");
await ask("Review my resume and find jobs that match my skills and experience.", "test-data/resumes/meera-placeholder-scanned.pdf");
await sql`delete from core.conversations where user_id = ${u.id}`;
process.exit(0);
