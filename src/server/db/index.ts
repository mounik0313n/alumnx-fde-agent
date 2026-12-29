import { neon } from "@neondatabase/serverless";

// One HTTP-based client. Works in Vercel functions and in local scripts.
// Use the tagged template: await sql`select ... where id = ${id}`
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
export const sql = neon(url);
