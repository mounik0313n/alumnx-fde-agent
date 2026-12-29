import { sql } from "@/server/db";

// Warm-up ping (ADR-013): wakes the function and the database before judges arrive.
export async function GET() {
  const t = Date.now();
  await sql`select 1`;
  return Response.json({ ok: true, dbMs: Date.now() - t });
}
