import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { randomBytes } from "node:crypto";
import { sameText, verifyPassword } from "./security";
import { sql } from "@/server/infra/db";
import type { Session } from "@/server/types";

const COOKIE = "ax_session";
/** Remembers this browser's guest account, so signing out and back in as Candidate returns to the same chats. */
const GUEST_COOKIE = "ax_guest";
const GUEST_DAYS = 30;
const key = () => new TextEncoder().encode(process.env.SESSION_SECRET!);


// A fixed scrypt hash used when the username is unknown, so a wrong username costs the same time as a wrong
// password (no user enumeration by timing).
const DUMMY_HASH = "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$" + "A".repeat(86);

/**
 * Login. Accounts live in core.users with an scrypt hash and a role ('user' = learner, 'admin').
 * The env demo admin (DEMO_USERNAME + DEMO_PASSWORD_HASH, or DEMO_PASSWORD locally) still works as a bootstrap.
 */
export async function verifyLogin(username: string, password: string): Promise<Session | null> {
  const name = username.trim().toLowerCase();
  const rows = (await sql`select id, username, role, password_hash, disabled from core.users where lower(username) = ${name}`) as
    { id: string; username: string; role: "user" | "admin"; password_hash: string | null; disabled: boolean }[];
  const u = rows[0];

  if (u?.password_hash) {
    if (!verifyPassword(password, u.password_hash) || u.disabled) return null;
    await sql`update core.users set last_login_at = now() where id = ${u.id}`;
    return { userId: u.id, username: u.username, role: u.role };
  }

  // Bootstrap admin from env.
  const envHash = process.env.DEMO_PASSWORD_HASH;
  const userOk = sameText(name, (process.env.DEMO_USERNAME ?? "").toLowerCase());
  // No hash and no (non-empty) password configured: password login for the env admin is off, never "empty matches empty".
  const plain = process.env.DEMO_PASSWORD ?? "";
  const passOk = envHash ? verifyPassword(password, envHash) : plain.length > 0 && sameText(password, plain);
  if (!u) verifyPassword(password, DUMMY_HASH); // equalise timing for unknown usernames
  if (!(userOk && passOk) || u?.disabled) return null;
  const r = (await sql`insert into core.users (username, role, last_login_at) values (${process.env.DEMO_USERNAME!}, 'admin', now())
    on conflict (username) do update set last_login_at = now() returning id, username, role`)[0] as
    { id: string; username: string; role: "user" | "admin" };
  return { userId: r.id, username: r.username, role: r.role };
}

/**
 * One-click sample logins (no password), for the hackathon demo.
 * - candidate: a private guest account per browser, remembered for 30 days (signed ax_guest cookie), so a
 *   returning visitor gets their history back and visitors never see each other's chats.
 * - admin: the shared demo admin account. Turn it off with DEMO_ADMIN_BUTTON=false.
 * Spend stays bounded by the per-account and global daily budgets in limits.ts.
 */
export async function demoSession(role: "candidate" | "admin"): Promise<Session | null> {
  if (role === "admin") {
    if (process.env.DEMO_ADMIN_BUTTON === "false") return null;
    const name = process.env.DEMO_USERNAME || "demo";
    const r = (await sql`insert into core.users (username, role, last_login_at) values (${name}, 'admin', now())
      on conflict (username) do update set last_login_at = now() returning id, username, role, disabled`)[0] as
      { id: string; username: string; role: Session["role"]; disabled: boolean };
    return r.disabled || r.role !== "admin" ? null : { userId: r.id, username: r.username, role: "admin" };
  }
  const jar = await cookies();
  const remembered = jar.get(GUEST_COOKIE)?.value;
  if (remembered) {
    try {
      const { payload } = await jwtVerify(remembered, key());
      const rows = (await sql`update core.users set last_login_at = now()
        where id = ${String(payload.guestId)} and role = 'user' and not disabled returning id, username`) as { id: string; username: string }[];
      if (rows[0]) return { userId: rows[0].id, username: rows[0].username, role: "user" };
    } catch { /* expired or tampered: make a new guest */ }
  }
  const name = `candidate-${randomBytes(4).toString("hex")}`;
  const r = (await sql`insert into core.users (username, role, last_login_at) values (${name}, 'user', now())
    returning id, username, role`)[0] as { id: string; username: string; role: Session["role"] };
  const guest = await new SignJWT({ guestId: r.id }).setProtectedHeader({ alg: "HS256" })
    .setIssuedAt().setExpirationTime(`${GUEST_DAYS}d`).sign(key());
  jar.set(GUEST_COOKIE, guest, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: GUEST_DAYS * 86400,
  });
  return { userId: r.id, username: r.username, role: "user" };
}

export async function startSession(s: Session) {
  const token = await new SignJWT({ ...s }).setProtectedHeader({ alg: "HS256" })
    .setIssuedAt().setExpirationTime("7d").sign(key());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 7 * 86400,
  });
}

export async function endSession() {
  (await cookies()).delete(COOKIE);
}

export async function getSession(): Promise<Session | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key());
    // Role and status come from the database on every request, so disabling a user or changing a role takes
    // effect at once instead of when the 7-day token expires.
    const rows = (await sql`select username, role, disabled from core.users where id = ${String(payload.userId)}`) as
      { username: string; role: Session["role"]; disabled: boolean }[];
    if (!rows[0] || rows[0].disabled) return null;
    return { userId: String(payload.userId), username: rows[0].username, role: rows[0].role };
  } catch {
    return null;
  }
}
