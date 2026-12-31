import { randomUUID } from "node:crypto";
import { sql } from "@/server/infra/db";
import { chatErrorMessage } from "@/server/chat/errors";
import { eventFor } from "@/server/auth/visibility";
import { sameOrigin } from "@/server/auth/security";
import { after } from "next/server";
import { getSession } from "@/server/auth/session";
import { runChat, type ChatOutcome } from "@/server/agent/run";
import { eventIdsFor, handleEvent, sweep } from "@/server/worker/handlers";
import { publishEvents, queueEnabled } from "@/server/worker/queue";
import { errorText } from "@/server/llm/errors";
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
  const reqId = randomUUID().slice(0, 8);
  const enc = new TextEncoder();
  const body = new ReadableStream({
    async start(controller) {
      // If the browser goes away, keep running: the reply is still saved (and its cost counted), and shows on return.
      let open = true;
      const send = (e: ChatEvent) => {
        if (!open) return;
        try { controller.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`)); } catch { open = false; }
      };
      let meta: Extract<ChatEvent, { type: "meta" }> | null = null;
      try {
        for await (const e of runChat(input, outcome)) {
          if (e.type === "meta") meta = e;
          const out = eventFor(session, e); if (out) send(out);
        }
      } catch (e) {
        const message = chatErrorMessage(e);
        // Limits and bad input are expected; only real failures are logged, with ids to trace them.
        if (!(e instanceof UserFacingError)) {
          console.error(JSON.stringify({ msg: "chat failed", reqId, userId: session.userId, conversationId: meta?.conversationId,
            error: errorText(e).slice(0, 500) }));
        }
        // The question was already saved: save the failure too, so the chat never shows a question with no reply.
        if (meta) {
          await sql`insert into core.messages (id, conversation_id, role, content, meta)
            values (${meta.assistantMessageId}, ${meta.conversationId}, 'assistant', ${message}, ${JSON.stringify({ error: true, reqId })})
            on conflict (id) do nothing`.catch(() => {});
        }
        send({ type: "error", message });
      } finally {
        if (open) try { controller.close(); } catch { /* already closed */ }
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
