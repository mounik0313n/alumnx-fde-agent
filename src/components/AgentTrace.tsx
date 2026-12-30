"use client";

import type { AgentPlan, AgentStep, MessageUsage } from "@/server/types";
import { fmtInt, fmtMs, fmtUsd } from "./format";

const TOOL: Record<string, { label: string; icon: string }> = {
  plan: { label: "Plan", icon: "🧭" },
  search_knowledge_base: { label: "Knowledge Base", icon: "📚" },
  find_jobs_for_resume: { label: "Jobs for resume (MCP)", icon: "📄" },
  find_jobs_by_keyword: { label: "Jobs by keyword (MCP)", icon: "💼" },
  get_shown_jobs: { label: "Earlier jobs", icon: "🗂️" },
  // older messages (planner design)
  search_kb: { label: "Knowledge Base", icon: "📚" },
  analyse_resume: { label: "Read resume", icon: "📄" },
  get_profile: { label: "Saved profile", icon: "👤" },
  find_jobs: { label: "Alumnx Jobs (MCP)", icon: "💼" },
  recall_jobs: { label: "Earlier jobs", icon: "🗂️" },
  compose: { label: "Write answer", icon: "✍️" },
  verify: { label: "Fact check", icon: "🛡️" },
};
const label = (t: string) => TOOL[t] ?? { label: t, icon: "•" };

const VERIFY: Record<string, string> = {
  pass: "every number and date matched the cited KB text",
  retry_pass: "first draft had an unverified fact, rewritten and re-checked",
  refused: "could not verify, so the assistant declined instead of guessing",
  skipped: "no KB facts to check",
};

const GUARD: Record<string, string> = {
  off_topic_declined: "off-topic request declined",
  contact_details_removed: "contact details removed from the resume before any model saw it",
  facts_rewritten: "unverified fact removed",
  unverified_answer_refused: "unverified answer replaced",
  instruction_leak_blocked: "attempt to reveal instructions blocked",
  email_redacted: "unknown email address removed",
  phone_redacted: "unknown phone number removed",
  secret_redacted: "secret-looking string removed",
  run_limit: "per-run model call limit reached",
  kill_switch_jobs: "job search switched off",
  no_tool_needed: "answered without a tool (greeting or off-topic)",
};

function StepIcon({ state }: { state: AgentStep["state"] }) {
  if (state === "start") return <span aria-label="running" className="spin inline-block h-3 w-3 rounded-full border-2 border-wa-teal border-t-transparent" />;
  if (state === "error") return <span aria-label="failed" className="text-red-600">✕</span>;
  return <span aria-label="done" className="text-wa-teal">✓</span>;
}

/** Live chips while the agent works. */
export function LiveSteps({ plan, steps }: { plan?: AgentPlan; steps?: AgentStep[] }) {
  if (!plan && !steps?.length) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1" aria-live="polite">
      {plan && (
        <span className="rise inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] text-ink-2">
          <span className="text-wa-teal">✓</span> {label("plan").icon} planned {plan.steps.length ? plan.steps.map((s) => label(s).label).join(" → ") : "a direct reply"}
        </span>
      )}
      {(steps ?? []).filter((s) => s.tool !== "verify").map((s, i) => (
        <span key={i} className="rise inline-flex items-center gap-1 rounded-full bg-subtle px-2 py-0.5 text-[11px] text-ink-2">
          <StepIcon state={s.state} /> {label(s.tool).icon} {label(s.tool).label}{s.ms !== undefined && <span className="text-muted">· {fmtMs(s.ms)}</span>}
        </span>
      ))}
    </div>
  );
}

/** "How I answered": the agent (LLM and prompt version), each tool run, the fact check, guardrails and cost per stage. */
export default function AgentTrace({ plan, steps, usage, ttfwMs, groundingAction, guardrails, model, promptVersion }: {
  plan?: AgentPlan; steps?: AgentStep[]; usage?: MessageUsage; ttfwMs?: number; groundingAction?: string; guardrails?: string[];
  model?: string; promptVersion?: string;
}) {
  if (!usage && !plan) return null;
  const verify = groundingAction ?? steps?.find((s) => s.tool === "verify")?.detail;
  return (
    <details className="group text-xs text-ink-2">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-full bg-panel/80 px-2 py-0.5 ring-1 ring-line hover:bg-panel">
        <span aria-hidden>🧠</span> How I answered
        {usage && <span className="text-muted">· {fmtInt(usage.totalTokens)} tokens · {fmtUsd(usage.totalCostUsd)}</span>}
        {ttfwMs !== undefined && ttfwMs > 0 && <span className="text-muted">· {fmtMs(ttfwMs)} to first word</span>}
        <span aria-hidden className="transition group-open:rotate-180">▾</span>
      </summary>
      <div className="rise mt-1.5 space-y-3 rounded-xl bg-panel p-3 shadow-sm ring-1 ring-line">
        {model && (
          <p>
            <span className="font-semibold text-ink">Agent</span> · LLM <code className="rounded bg-subtle px-1">{model}</code>
            {promptVersion && <> · system prompt <code className="rounded bg-subtle px-1">{promptVersion}</code></>}
            {usage && <> · {usage.stages.filter((s) => s.stage.startsWith("agent")).length} LLM calls</>}
          </p>
        )}
        {plan && (
          <section>
            <h4 className="mb-1 font-semibold text-ink">Plan <span className="font-normal text-muted">· {plan.model}{plan.ms ? ` · ${fmtMs(plan.ms)}` : ""}</span></h4>
            <p>
              Question type <code className="rounded bg-subtle px-1">{plan.category}</code>
              {plan.jobQuery && <> · job search for <code className="rounded bg-subtle px-1">{plan.jobQuery}</code></>}
            </p>
          </section>
        )}
        {steps && steps.length > 0 && (
          <section>
            <h4 className="mb-1 font-semibold text-ink">Steps</h4>
            <ol className="relative space-y-1.5 border-l border-line pl-4">
              {steps.map((s, i) => (
                <li key={i} className="relative">
                  <span className="absolute -left-[21px] top-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-panel text-[10px]"><StepIcon state={s.state} /></span>
                  <span className="font-medium text-ink">{label(s.tool).icon} {label(s.tool).label}</span>
                  {s.ms !== undefined && <span className="text-muted"> · {fmtMs(s.ms)}</span>}
                  {s.detail && <div className="text-muted">{s.tool === "verify" ? VERIFY[s.detail] ?? s.detail : s.detail}</div>}
                </li>
              ))}
            </ol>
          </section>
        )}
        {(verify || (guardrails && guardrails.length > 0)) && (
          <section>
            <h4 className="mb-1 font-semibold text-ink">Guardrails</h4>
            <ul className="flex flex-wrap gap-1">
              {verify && (
                <li className={`rounded-full px-2 py-0.5 ring-1 ${verify === "refused" ? "bg-amber-50 text-amber-900 ring-amber-200 dark:bg-amber-900/30 dark:text-amber-200 dark:ring-amber-800" : "bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-200 dark:ring-emerald-800"}`}>
                  🛡️ fact check: {VERIFY[verify] ?? verify}
                </li>
              )}
              {(guardrails ?? []).map((g) => (
                <li key={g} className="rounded-full bg-subtle px-2 py-0.5 ring-1 ring-line">{GUARD[g] ?? g}</li>
              ))}
            </ul>
          </section>
        )}
        {usage && (
          <section className="overflow-x-auto">
            <h4 className="mb-1 font-semibold text-ink">Tokens and cost by stage</h4>
            <table className="w-full text-left">
              <thead className="text-muted">
                <tr><th className="pr-2 font-medium">Stage</th><th className="pr-2 font-medium">Model</th>
                  <th className="pr-2 text-right font-medium">In</th><th className="pr-2 text-right font-medium">Out</th>
                  <th className="pr-2 text-right font-medium">Thinking</th><th className="pr-2 text-right font-medium">Time</th>
                  <th className="text-right font-medium">Cost</th></tr>
              </thead>
              <tbody>
                {usage.stages.map((s, i) => (
                  <tr key={i} className="border-t border-line">
                    <td className="pr-2">{s.stage}</td><td className="pr-2 text-muted">{s.model}</td>
                    <td className="pr-2 text-right tabular-nums">{fmtInt(s.inputTokens)}</td>
                    <td className="pr-2 text-right tabular-nums">{fmtInt(s.outputTokens)}</td>
                    <td className="pr-2 text-right tabular-nums">{fmtInt(s.thinkingTokens)}</td>
                    <td className="pr-2 text-right tabular-nums">{s.latencyMs ? fmtMs(s.latencyMs) : "–"}</td>
                    <td className="text-right tabular-nums">{fmtUsd(s.costUsd)}</td>
                  </tr>
                ))}
                <tr className="border-t border-line font-semibold text-ink">
                  <td className="pr-2" colSpan={2}>Total</td>
                  <td className="pr-2 text-right tabular-nums" colSpan={3}>{fmtInt(usage.totalTokens)}</td>
                  <td />
                  <td className="text-right tabular-nums">{fmtUsd(usage.totalCostUsd)}</td>
                </tr>
              </tbody>
            </table>
          </section>
        )}
      </div>
    </details>
  );
}
