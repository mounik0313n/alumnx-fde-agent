import { errorText, isQuota, isUnavailable } from "@/server/llm/errors";
import { UserFacingError } from "@/server/types";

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
  if (isQuota(e) || /quota/i.test(t)) return "The assistant is very busy right now (AI usage limit reached). Please try again in a minute.";
  if (isUnavailable(e)) return "The AI service didn't respond just now. Please try again in a few seconds.";
  return "Something went wrong on our side. Please try again.";
}
