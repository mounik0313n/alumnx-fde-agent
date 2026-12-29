import { endSession } from "@/server/auth";
import { sameOrigin } from "@/server/security";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Bad origin." }, { status: 403 });
  await endSession();
  return Response.json({ ok: true });
}
