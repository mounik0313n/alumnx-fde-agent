import { eventFor } from "@/server/visibility";
import { sameOrigin } from "@/server/security";
import { after } from "next/server";
import { getSession } from "@/server/auth";
import { runChat, type ChatOutcome } from "@/server/agent/run";
import { eventIdsFor, handleEvent, sweep } from "@/server/worker/handlers";
import { publishEvents, queueEnabled } from "@/server/queue";
import { UserFacingError, type ChatEvent } from "@/server/types";

export const maxDuration = 60;

export async function POST(req: Request) {
  if (!sameOrigin(req)) return Response.json({ error: "Bad origin." }, { status: 403 });
  const session = await getSession();
  if (!session) return Response.json({ error: "Please log in." }, { status: 401 });

  const form = await req.formData();
  const file = form.get("file");
  const input = {
    session,
    conversationId: (form.get("conversationId") as string) || undefined,
    message: String(form.get("message") ?? ""),
    file: file instanceof File && file.size > 0 ? file : null,
    saveProfile: form.get("saveProfile") === "true",
  };

  const outcome: { value: ChatOutcome } = { value: null };
  const enc = new TextEncoder();
  const body = new ReadableStream({
    async start(controller) {
      const send = (e: ChatEvent) => controller.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`));
      try {
        for await (const e of runChat(input, outcome)) { const out = eventFor(session, e); if (out) send(out); }
      } catch (e) {
        console.error("chat failed", e);
        const busy = /429|RESOURCE_EXHAUSTED|quota/i.test(String((e as Error)?.message ?? e));
        send({ type: "error", message: e instanceof UserFacingError ? e.message
          : busy ? "The assistant is very busy right now (AI usage limit reached). Please try again in a minute."
          : "Something went wrong on our side. Please try again." });
      } finally {
        controller.close();
      }
    },
  });

  // Background work runs after the reply is sent: published to QStash for the worker, or run in-process
  // when QStash is not configured (or refused a publish). Nothing is lost: the event is already in raw.events.
  after(async () => {
    try {
      if (outcome.value) {
        const ids = await eventIdsFor(outcome.value.assistantMessageId);
        for (const id of await publishEvents(ids)) await handleEvent(id);
      }
      if (!queueEnabled()) await sweep(3); // with QStash, a schedule runs the sweep instead
    } catch (e) { console.error("background work failed", e); }
  });

  return new Response(body, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" },
  });
}
