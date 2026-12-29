import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

/**
 * Password hashing with scrypt (memory-hard, built into Node). Stored as `scrypt$N$r$p$salt$hash` (base64url),
 * so the live server holds only the hash, never the password.
 */
const N = 16384, R = 8, P = 1, KEYLEN = 64;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, KEYLEN, { N, r: R, p: P });
  return ["scrypt", N, R, P, salt.toString("base64url"), hash.toString("base64url")].join("$");
}

export function verifyPassword(password: string, stored: string): boolean {
  const [alg, n, r, p, salt, hash] = stored.split("$");
  if (alg !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const actual = scryptSync(password, Buffer.from(salt, "base64url"), expected.length, { N: Number(n), r: Number(r), p: Number(p) });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Constant-time string comparison (hashes first so lengths match). */
export function sameText(a: string, b: string): boolean {
  const h = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(h(a), h(b));
}

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Keyed hash of a client IP, so throttling works without storing raw addresses. */
export const hashIp = (ip: string) => createHmac("sha256", process.env.SESSION_SECRET ?? "dev").update(ip).digest("hex").slice(0, 32);

/**
 * CSRF guard for state-changing requests: the Origin header (sent by every modern browser on POST)
 * must match the host. Together with the SameSite=Lax session cookie this blocks cross-site posts.
 */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return process.env.NODE_ENV !== "production"; // curl and scripts locally; browsers always send it
  try {
    return new URL(origin).host === (req.headers.get("x-forwarded-host") ?? req.headers.get("host"));
  } catch {
    return false;
  }
}
