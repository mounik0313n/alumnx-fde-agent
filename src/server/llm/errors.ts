/**
 * Reading model-call errors safely. A proxy in front of the relay can answer with a whole HTML page
 * (for example Render's 502 page, with base64 fonts inside). Matching "429" anywhere in that text once
 * turned an outage into a fake "usage limit" and skipped the retry, so pages are reduced to their title.
 */

const HTML = /<!doctype html|<html[\s>]/i;

/** The text of an error message with any HTML page replaced by "HTML page: <title>". */
export function cleanText(s: string): string {
  if (!HTML.test(s)) return s;
  const title = /<title>([^<]{0,80})<\/title>/i.exec(s)?.[1]?.trim();
  const start = s.search(HTML);
  return `${s.slice(0, start)}HTML page: ${title || "untitled"}`.replace(/\s+/g, " ").trim();
}

/** Every message, status and cause in an error chain, cleaned, so a 429 wrapped by a tool or retry is still recognised. */
export function errorText(e: unknown, depth = 0): string {
  if (!e || depth > 3) return "";
  const x = e as { message?: unknown; status?: unknown; cause?: unknown };
  const own = [x.message, x.status, typeof e === "string" ? e : ""].filter(Boolean).map((v) => cleanText(String(v)));
  return [...own, errorText(x.cause, depth + 1)].filter(Boolean).join(" ");
}

/** The HTTP status of the first error in the chain that has one: `status`, a JSON `"code": 503`, or a page titled "502". */
export function errorStatus(e: unknown, depth = 0): number | undefined {
  if (!e || depth > 3) return undefined;
  const x = e as { status?: unknown; message?: unknown; cause?: unknown };
  if (typeof x.status === "number" && x.status >= 100) return x.status;
  const m = String(x.message ?? "");
  const code = /"code"\s*:\s*(\d{3})\b/.exec(m)?.[1] ?? (HTML.test(m) ? /<title>\s*(\d{3})\b/i.exec(m)?.[1] : undefined);
  return code ? Number(code) : errorStatus(x.cause, depth + 1);
}

/** Over a quota or rate limit: retrying at once is pointless. */
export function isQuota(e: unknown): boolean {
  const status = errorStatus(e);
  if (status === 429) return true;
  const t = errorText(e);
  return /RESOURCE_EXHAUSTED|monthly budget|PerDay|per day/i.test(t) || (status === undefined && /\b429\b/.test(t));
}

/** The model service or something in front of it is down for a moment: worth a retry after a short wait. */
export function isUnavailable(e: unknown): boolean {
  const status = errorStatus(e);
  if (status !== undefined && status >= 500 && status <= 504) return true;
  return /\bUNAVAILABLE\b|overloaded|fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|socket hang up/i.test(errorText(e));
}

/** Worth one more try: a blip, a timeout, or a rate limit that a later call may clear. */
export function isRetryable(e: unknown): boolean {
  return isUnavailable(e) || isQuota(e) || /timeout|aborted/i.test(errorText(e));
}
