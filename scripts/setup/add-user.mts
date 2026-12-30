// Creates or updates an account with an scrypt password hash.
//   npm run user:add -- <username> <user|admin>
// The password comes from NEW_USER_PASSWORD, or a strong random one is generated. A generated password is written
// to .env.local (git-ignored) as <USERNAME>_PASSWORD and never printed.
import { neon } from "@neondatabase/serverless";
import { randomBytes } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { hashPassword } from "../../src/server/auth/security";

const [username, role = "user"] = process.argv.slice(2);
if (!username || !/^[a-z0-9_.-]{3,40}$/i.test(username) || !["user", "admin"].includes(role)) {
  console.error("usage: npm run user:add -- <username> <user|admin>"); process.exit(1);
}
let password = process.env.NEW_USER_PASSWORD ?? "";
let generated = false;
if (!password) { password = randomBytes(12).toString("base64url"); generated = true; }
if (password.length < 10) { console.error("Password must be at least 10 characters."); process.exit(1); }

const sql = neon(process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL!);
await sql`insert into core.users (username, role, password_hash) values (${username}, ${role}, ${hashPassword(password)})
  on conflict (username) do update set role = excluded.role, password_hash = excluded.password_hash, disabled = false`;
if (generated) {
  const key = `${username.toUpperCase().replace(/[^A-Z0-9]/g, "_")}_PASSWORD`;
  const env = readFileSync(".env.local", "utf8");
  if (env.split(/\r?\n/).some((l) => l.startsWith(`${key}=`))) {
    console.error(`${key} already exists in .env.local: not overwritten. The new password was NOT saved anywhere; rerun with NEW_USER_PASSWORD.`);
    process.exit(1);
  }
  appendFileSync(".env.local", `${env.endsWith("\n") ? "" : "\n"}# test account created by scripts/add-user.mts\n${key}=${password}\n`);
  console.log(`Account '${username}' (${role}) saved. Its password is in .env.local as ${key}.`);
} else {
  console.log(`Account '${username}' (${role}) saved with the password from NEW_USER_PASSWORD.`);
}
