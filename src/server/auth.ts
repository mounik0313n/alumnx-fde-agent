import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { sameText, verifyPassword } from "./security";
import { sql } from "./db";
import type { Session } from "./types";

const COOKIE = "ax_session";
const key = () => new TextEncoder().encode(process.env.SESSION_SECRET!);


/** Checks the demo login from env and returns the user row, creating it once. */
export async function verifyLogin(username: string, password: string): Promise<Session | null> {
  // Production stores only an scrypt hash (DEMO_PASSWORD_HASH); a plain DEMO_PASSWORD is accepted for local dev.
  const hash = process.env.DEMO_PASSWORD_HASH;
  const userOk = sameText(username, process.env.DEMO_USERNAME!);
  const passOk = hash ? verifyPassword(password, hash) : sameText(password, process.env.DEMO_PASSWORD ?? "\u0000");
  const ok = userOk && passOk;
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
