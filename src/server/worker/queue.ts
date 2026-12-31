import { Client, Receiver } from "@upstash/qstash";

// Upstash QStash: the event bus between the chat (producer) and the worker endpoint (consumer).
// The chat publishes one message per outbox event and returns; QStash delivers it to /api/worker with
// retries and backoff, signed so nobody else can call the worker. Without keys, delivery is in-process.

/** Where QStash delivers: WORKER_BASE_URL, else this deployment's production domain. Never localhost (unreachable). */
export function workerBase(): string | null {
  const raw = process.env.WORKER_BASE_URL
    || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  if (!raw || /localhost|127\.0\.0\.1/.test(raw)) return null;
  return raw.replace(/\/$/, "");
}

let client: Client | null | undefined;
function qstash(): Client | null {
  if (client !== undefined) return client;
  // QSTASH_URL is the account's region endpoint (the Vercel integration sets it); tokens only work there.
  // Signing keys are required too: without them the worker refuses every delivery, so publishing would strand events.
  client = process.env.QSTASH_TOKEN && process.env.QSTASH_CURRENT_SIGNING_KEY && process.env.QSTASH_NEXT_SIGNING_KEY && workerBase()
    ? new Client({ token: process.env.QSTASH_TOKEN, baseUrl: process.env.QSTASH_URL || undefined })
    : null;
  return client;
}
export const queueEnabled = () => qstash() !== null;

/** Publishes the events; returns the ids QStash did NOT accept, so the caller can run those in-process. */
export async function publishEvents(ids: number[]): Promise<number[]> {
  const q = qstash();
  if (!q || !ids.length) return ids;
  const failed: number[] = [];
  await Promise.all(ids.map(async (id) => {
    try {
      await q.publishJSON({
        url: `${workerBase()}/api/worker`,
        body: { eventId: id },
        retries: 3,
        deduplicationId: `event-${id}`, // a retried publish never runs the event twice
      });
    } catch (e) {
      console.error("qstash publish failed", e);
      failed.push(id);
    }
  }));
  return failed;
}

let receiver: Receiver | null | undefined;
/** Verifies the Upstash-Signature header. False when keys are missing or the signature is bad. */
export async function verifyQStash(req: Request, body: string): Promise<boolean> {
  if (receiver === undefined) {
    const current = process.env.QSTASH_CURRENT_SIGNING_KEY, next = process.env.QSTASH_NEXT_SIGNING_KEY;
    receiver = current && next ? new Receiver({ currentSigningKey: current, nextSigningKey: next }) : null;
  }
  const signature = req.headers.get("upstash-signature");
  if (!receiver || !signature) return false;
  try {
    return await receiver.verify({ signature, body, clockTolerance: 5 });
  } catch {
    return false;
  }
}
