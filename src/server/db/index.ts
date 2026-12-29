import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

// One HTTP-based client. Works in Vercel functions and in local scripts.
// Use the tagged template: await sql`select ... where id = ${id}`
// Created on first use, so building the app (Docker, CI) needs no database credentials.
let client: NeonQueryFunction<false, false> | null = null;
function db() {
  if (client) return client;
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  return (client = neon(url));
}

export const sql = new Proxy((() => {}) as unknown as NeonQueryFunction<false, false>, {
  apply: (_t, _this, args: Parameters<NeonQueryFunction<false, false>>) => db()(...args),
  get: (_t, prop) => {
    const v = Reflect.get(db(), prop);
    return typeof v === "function" ? v.bind(db()) : v;
  },
});
