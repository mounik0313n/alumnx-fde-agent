import { UserFacingError } from "@/server/types";

/** Every message, status and cause in an error chain, so a 429 wrapped by a tool or retry is still recognised. */
function errorText(e: unknown, depth = 0): string {
  if (!e || depth > 3) return "";
  const x = e as { message?: unknown; status?: unknown; cause?: unknown };
  return [x.message, x.status, String(e), errorText(x.cause, depth + 1)].filter(Boolean).join(" ");
}

/** What the user sees when a chat fails. Names the daily free-tier limit honestly instead of "try again in a minute". */
export function chatErrorMessage(e: unknown): string {
  if (e instanceof UserFacingError) return e.message;
  const t = errorText(e);
  if (/monthly budget/i.test(t)) {
    return "The assistant has used this month's AI budget. It is back on the 1st. Sorry about that.";
  }
  if (/PerDay|per day/i.test(t)) {
    return "The assistant has used today's AI limit. It is back after midnight US Pacific time (1:30 pm IST). Sorry about that.";
  }
  if (/429|RESOURCE_EXHAUSTED|quota/i.test(t)) return "The assistant is very busy right now (AI usage limit reached). Please try again in a minute.";
  return "Something went wrong on our side. Please try again.";
}
