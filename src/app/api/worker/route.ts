import { verifyQStash } from "@/server/queue";
import { handleEvent } from "@/server/worker/handlers";

// The worker: QStash delivers one outbox event per call. Runs as its own function, separate from the chat,
// so a slow or failing background job can never delay or break a reply. A 500 makes QStash retry.
export const maxDuration = 60;

export async function POST(req: Request) {
  const body = await req.text();
  if (!(await verifyQStash(req, body))) return Response.json({ error: "Bad signature." }, { status: 401 });
  const { eventId } = JSON.parse(body) as { eventId?: number };
  if (!Number.isInteger(eventId)) return Response.json({ error: "eventId required." }, { status: 400 });
  const ok = await handleEvent(eventId!);
  return Response.json({ ok }, { status: ok ? 200 : 500 });
}
