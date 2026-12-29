// Role check: what does a learner's browser receive vs an admin's? Run against a server:
//   tsx --env-file=.env.local scripts/check-roles.mts [baseUrl]
// Uses LEARNER_PASSWORD (learner) and DEMO_USERNAME / DEMO_PASSWORD (admin) from env. Prints no passwords.
const base = process.argv[2] ?? "http://localhost:3001";
const origin = new URL(base).origin;
const FORBIDDEN = ["\"plan\"", "\"step\"", "gemini-", "inputTokens", "totalCostUsd", "costUsd", "guardrails\":[\""];

async function login(username: string, password: string) {
  const r = await fetch(`${base}/api/login`, { method: "POST", headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({ username, password }) });
  return r.ok ? (r.headers.get("set-cookie") ?? "").split(";")[0] : null;
}

async function probe(label: string, cookie: string) {
  const fd = new FormData(); fd.set("message", "How much does the AI FDE Accelerator cost?");
  const chat = await (await fetch(`${base}/api/chat`, { method: "POST", body: fd, headers: { Cookie: cookie, Origin: origin } })).text();
  const convId = /"conversationId":"([^"]+)"/.exec(chat)?.[1];
  const list = await (await fetch(`${base}/api/conversations`, { headers: { Cookie: cookie } })).text();
  const conv = convId ? await (await fetch(`${base}/api/conversations/${convId}`, { headers: { Cookie: cookie } })).text() : "";
  const dash = await fetch(`${base}/api/dashboard?range=24h`, { headers: { Cookie: cookie } });
  const leaks = (t: string) => FORBIDDEN.filter((f) => t.includes(f));
  const answered = /"type":"delta"/.test(chat) && /"type":"done"/.test(chat);
  console.log(`${label}: answered=${answered} dashboard=${dash.status}`);
  console.log(`  stream internals:       ${leaks(chat).join(", ") || "none"}`);
  console.log(`  chat list internals:    ${leaks(list).join(", ") || "none"}`);
  console.log(`  conversation internals: ${leaks(conv).join(", ") || "none"}`);
  if (convId) await fetch(`${base}/api/conversations/${convId}`, { method: "DELETE", headers: { Cookie: cookie, Origin: origin } });
}

const learner = await login("learner", process.env.LEARNER_PASSWORD ?? "");
const wrong = await login("learner", "definitely-wrong-password");
const nobody = await login("no-such-user", "whatever-password");
console.log(`learner login: ${learner ? "ok" : "FAILED"} · wrong password: ${wrong ? "ACCEPTED (bad)" : "rejected"} · unknown user: ${nobody ? "ACCEPTED (bad)" : "rejected"}`);
if (learner) await probe("learner", learner);
await new Promise((r) => setTimeout(r, 4000));
const admin = await login(process.env.DEMO_USERNAME ?? "", process.env.DEMO_PASSWORD ?? "");
if (admin) await probe("admin", admin); else console.log("admin login FAILED");
