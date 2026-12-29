// Smoke test of the chat stream: logs in with DEMO_* from env, sends messages, prints the agent's events.
// Run: node --env-file=.env.local --import tsx scripts/smoke-events.mts [baseUrl] "message" ["message" ...]
const base = process.argv[2] ?? "http://localhost:3001";
const msgs = process.argv.slice(3);
const origin = new URL(base).origin;
const login = await fetch(`${base}/api/login`, { method: "POST", headers: { "Content-Type": "application/json", Origin: origin },
  body: JSON.stringify({ username: process.env.DEMO_USERNAME, password: process.env.DEMO_PASSWORD }) });
if (!login.ok) { console.log("login failed", login.status); process.exit(1); }
const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0];
let conversationId = "";
for (const m of msgs) {
  const fd = new FormData(); fd.set("message", m); if (conversationId) fd.set("conversationId", conversationId);
  const t0 = Date.now();
  const res = await fetch(`${base}/api/chat`, { method: "POST", body: fd, headers: { Cookie: cookie, Origin: origin } });
  const text = await res.text();
  const evs = text.split("\n\n").map((c) => c.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5)).join("")).filter(Boolean).map((d) => JSON.parse(d));
  let answer = "";
  console.log(`\n>>> ${m}  [${res.status}, ${Date.now() - t0} ms]`);
  for (const e of evs) {
    if (e.type === "meta") conversationId = e.conversationId;
    else if (e.type === "delta") answer += e.text;
    else if (e.type === "replace") answer = e.text;
    else if (e.type === "plan") console.log(`  plan: ${e.plan.category} [${e.plan.steps.join(", ")}] q="${e.plan.jobQuery ?? ""}" ${e.plan.model} ${e.plan.ms}ms followUps=${JSON.stringify(e.plan.followUps)}`);
    else if (e.type === "step" && e.step.state !== "start") console.log(`  step: ${e.step.tool} ${e.step.ms ?? ""}ms ${e.step.detail ?? ""}`);
    else if (e.type === "jobs") console.log(`  jobs: ${e.jobs.length}`);
    else if (e.type === "done") console.log(`  done: ${e.category} ttfw=${e.ttfwMs} grounding=${e.groundingAction} guardrails=${JSON.stringify(e.guardrails)} $${e.usage.totalCostUsd.toFixed(5)}`);
    else if (e.type === "error") console.log(`  ERROR: ${e.message}`);
  }
  console.log(`  answer: ${answer.replace(/\s+/g, " ").slice(0, 220)}`);
  await new Promise((r) => setTimeout(r, 4500));
}
