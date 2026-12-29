// Applies db/*.sql in order. Run: npm run db:migrate
import { neon } from "@neondatabase/serverless";
import { readFileSync, readdirSync } from "node:fs";

const sql = neon(process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL!);
for (const f of readdirSync("db").filter((x) => x.endsWith(".sql")).sort()) {
  const text = readFileSync(`db/${f}`, "utf8").replace(/--.*$/gm, "");
  for (const stmt of text.split(/;\s*$/m).map((s) => s.trim()).filter(Boolean)) {
    await sql.query(stmt);
  }
  console.log("applied", f);
}
const t = await sql`select table_schema, table_name from information_schema.tables
  where table_schema in ('raw','core','kb') order by 1, 2`;
console.log(t.map((r) => `${r.table_schema}.${r.table_name}`).join(", "));
