// Shared contracts between the agent, the jobs pipeline, the API routes and the UI.
// Change only with care: every part of the app builds against these.

export type Citation = { id: string; section: string };

export type ResumeProfile = {
  headline: string;            // e.g. "Backend engineer, Python and AWS"
  yearsExperience: number;     // total professional years, 0 for freshers
  skills: string[];            // normalised, lower case
  roles: string[];             // titles the person fits, e.g. "ai engineer"
  locations: string[];         // preferred or current cities, may be empty
  education: string[];
  summary: string;             // 2 or 3 sentences, no contact details
};

export type JobCard = {
  id: string;
  title: string;
  company: string;
  location: string;
  experience: string;          // as the portal states it, e.g. "2-4 years"
  url: string;                 // must be on alumnx.com
  score: number;               // 0 to 100, our blended score
  stretch: boolean;            // score below 45
  why: string;                 // one or two sentences
  matchedSkills: string[];
  missingSkills: string[];
};

export type StageUsage = {
  stage: string; model: string; inputTokens: number; outputTokens: number;
  thinkingTokens: number; costUsd: number; latencyMs: number;
};

export type MessageUsage = { stages: StageUsage[]; totalTokens: number; totalCostUsd: number };

/** Server-sent events from POST /api/chat, one JSON object per `data:` line. */
export type ChatEvent =
  | { type: "meta"; conversationId: string; userMessageId: string; assistantMessageId: string }
  | { type: "status"; text: string }                       // e.g. "Reading your resume"
  | { type: "delta"; text: string }                        // streamed answer text
  | { type: "replace"; text: string }                      // grounding check replaced the answer
  | { type: "jobs"; jobs: JobCard[]; profile?: ResumeProfile }
  | { type: "plan"; plan: AgentPlan }                     // older planner design; no longer sent
  | { type: "step"; step: AgentStep }                      // a tool started or finished (same `tool`, state changes)
  | { type: "done"; category: string; citations: Citation[]; usage?: MessageUsage; ttfwMs: number; grounded: boolean;
      groundingAction: GroundingAction; followUps: string[]; guardrails: string[]; agent?: { model: string; promptVersion: string } }
  | { type: "error"; message: string };

/** What the planning agent decided for one message. */
export type AgentPlan = {
  category: string;
  steps: string[];          // tools in order: search_kb, analyse_resume, get_profile, find_jobs, recall_jobs
  jobQuery?: string;        // keywords for find_jobs, e.g. "react developer"
  followUps: string[];      // up to 3 short questions the user may ask next
  model: string;            // model that planned, or "fallback" if the planner failed
  ms: number;               // planner latency
};
/** One tool run, shown in the UI's agent trace. */
export type AgentStep = { tool: string; state: "start" | "done" | "error"; ms?: number; detail?: string };
/** What the grounding check did: pass, passed after one retry, refused, or not needed. */
export type GroundingAction = "pass" | "retry_pass" | "refused" | "skipped";

export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  category: string | null;
  citations: Citation[] | null;
  jobs: JobCard[] | null;
  meta: {
    usage?: MessageUsage; ttfwMs?: number; grounded?: boolean; attachment?: string;
    plan?: AgentPlan; steps?: AgentStep[]; groundingAction?: GroundingAction; followUps?: string[]; guardrails?: string[];
    model?: string; promptVersion?: string; tools?: string[];
  };
  feedback: "happy" | "neutral" | "unhappy" | null;
  createdAt: string;
};

export type ConversationSummary = { id: string; title: string; updatedAt: string; costUsd?: number; messages: number };

export type Session = { userId: string; username: string; role: "user" | "admin" };

/** An error whose message is safe to show the user. */
export class UserFacingError extends Error {}
