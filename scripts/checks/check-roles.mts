// Role check: what does a learner's browser receive vs an admin's? Run against a server:
//   npx tsx --env-file=.env.local scripts/checks/check-roles.mts [baseUrl]
// Uses the one-click sample sign-ins (/api/login/demo). No passwords involved.
const base = process.argv[2] ?? "http://localhost:3001";
const origin = new URL(base).origin;
const FORBIDDEN = ["\"plan\"", "\"step\"", "gemini-", "inputTokens", "totalCostUsd", "costUsd", "guardrails\":[\""];

async function login(role: "candidate" | "admin") {
  const r = await fetch(`${base}/api/login/demo`, { method: "POST", headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({ role }) });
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

const candidate = await login("candidate");
const candidate2 = await login("candidate");
const crossOrigin = await fetch(`${base}/api/login/demo`, { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://evil.example" },
  body: JSON.stringify({ role: "admin" }) });
console.log(`candidate sign-in: ${candidate ? "ok" : "FAILED"} · cross-site admin sign-in: ${crossOrigin.status === 403 ? "blocked (403)" : `NOT blocked (${crossOrigin.status})`}`);
if (candidate) await probe("candidate", candidate);
if (candidate && candidate2) {
  const other = await (await fetch(`${base}/api/conversations`, { headers: { Cookie: candidate2 } })).json();
  console.log(`second candidate sees ${Array.isArray(other) ? other.length : "?"} chats (should be 0: guests are private)`);
}
await new Promise((r) => setTimeout(r, 4000));
const admin = await login("admin");
if (admin) await probe("admin", admin); else console.log("admin sign-in FAILED");
