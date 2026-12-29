import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { timingSafeEqual, createHash } from "node:crypto";
import { sql } from "./db";
import type { Session } from "./types";

const COOKIE = "ax_session";
const key = () => new TextEncoder().encode(process.env.SESSION_SECRET!);

function same(a: string, b: string) {
  const h = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(h(a), h(b));
}

/** Checks the demo login from env and returns the user row, creating it once. */
export async function verifyLogin(username: string, password: string): Promise<Session | null> {
  const ok = same(username, process.env.DEMO_USERNAME!) && same(password, process.env.DEMO_PASSWORD!);
  if (!ok) return null;
  const rows = await sql`insert into core.users (username, role) values (${username}, 'admin')
    on conflict (username) do update set username = excluded.username returning id, username, role`;
  const r = rows[0] as { id: string; username: string; role: "user" | "admin" };
  return { userId: r.id, username: r.username, role: r.role };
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
    return { userId: String(payload.userId), username: String(payload.username), role: payload.role as Session["role"] };
  } catch {
    return null;
  }
}
