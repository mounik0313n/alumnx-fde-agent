import { verifyQStash } from "@/server/worker/queue";
import { handleEvent } from "@/server/worker/handlers";

// The worker: QStash delivers one outbox event per call. Runs as its own function, separate from the chat,
// so a slow or failing background job can never delay or break a reply. A 500 makes QStash retry.
export const maxDuration = 60;

export async function POST(req: Request) {
  const body = await req.text();
  if (!(await verifyQStash(req, body))) return Response.json({ error: "Bad signature." }, { status: 401 });
  // Postgres bigint ids arrive as text ("393"): accept a number or a numeric string, nothing else.
  let eventId: number;
  try { eventId = Number((JSON.parse(body) as { eventId?: unknown }).eventId); } catch { eventId = NaN; }
  if (!Number.isSafeInteger(eventId) || eventId <= 0) return Response.json({ error: "eventId required." }, { status: 400 });
  const ok = await handleEvent(eventId);
  return Response.json({ ok }, { status: ok ? 200 : 500 });
}
