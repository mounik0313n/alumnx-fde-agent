import type { ChatEvent, ChatMessage, ConversationSummary, Session } from "./types";

/**
 * What a learner may see. Admins get everything (tools, model, prompt version, tokens, cost) for the trace and the
 * dashboard; learners get the answer, sources, jobs and the fact-check result. Applied on the server,
 * so internals never reach a learner's browser, not even in DevTools.
 */
export const isAdmin = (s: Session) => s.role === "admin";

export function eventFor(s: Session, e: ChatEvent): ChatEvent | null {
  if (isAdmin(s)) return e;
  if (e.type === "plan" || e.type === "step") return null;
  if (e.type === "done") return { ...e, usage: undefined, guardrails: [], category: "", agent: undefined };
  return e;
}

export function messageFor(s: Session, m: ChatMessage): ChatMessage {
  if (isAdmin(s)) return m;
  const { attachment, groundingAction, followUps, grounded } = m.meta ?? {};
  return { ...m, category: null, meta: { attachment, groundingAction, followUps, grounded } };
}

export function summaryFor(s: Session, c: ConversationSummary): ConversationSummary {
  return isAdmin(s) ? c : { ...c, costUsd: undefined };
}
