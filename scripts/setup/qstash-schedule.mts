// Creates (or updates) the QStash schedule that calls the worker sweep every 5 minutes.
//   npm run qstash:schedule -- https://alumnx-fde-agent.vercel.app
// Needs QSTASH_TOKEN in .env.local. Safe to run again: the schedule id is fixed.
import { Client } from "@upstash/qstash";

const base = (process.argv[2] ?? process.env.WORKER_BASE_URL ?? "").replace(/\/$/, "");
if (!process.env.QSTASH_TOKEN || !base.startsWith("https://")) {
  console.error("Usage: npm run qstash:schedule -- https://<your-domain>   (QSTASH_TOKEN must be set)");
  process.exit(1);
}
const q = new Client({ token: process.env.QSTASH_TOKEN, baseUrl: process.env.QSTASH_URL || undefined });
const r = await q.schedules.create({ scheduleId: "alumnx-worker-sweep", destination: `${base}/api/worker/sweep`, cron: "*/5 * * * *", retries: 2 });
console.log(`schedule ${r.scheduleId}: every 5 minutes -> ${base}/api/worker/sweep`);
