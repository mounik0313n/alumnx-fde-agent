import { verifyQStash } from "@/server/worker/queue";
import { sweep } from "@/server/worker/handlers";

// Safety net, called every 5 minutes by a QStash schedule (npm run qstash:schedule): processes any event
// that was never delivered (for example, a publish failed and the in-process fallback also died).
export const maxDuration = 60;

export async function POST(req: Request) {
  const body = await req.text();
  if (!(await verifyQStash(req, body))) return Response.json({ error: "Bad signature." }, { status: 401 });
  return Response.json({ processed: await sweep(10) });
}
