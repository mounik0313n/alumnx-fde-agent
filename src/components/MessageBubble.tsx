"use client";

import { useState } from "react";
import type { ChatMessage } from "@/server/types";
import Markdown from "./Markdown";
import JobCard from "./JobCard";
import AgentTrace, { LiveSteps } from "./AgentTrace";

export type UIMessage = ChatMessage & { key: string; pending?: boolean; status?: string; error?: string };
type Rating = NonNullable<ChatMessage["feedback"]>;

const FEEDBACK: { rating: Rating; emoji: string; label: string }[] = [
  { rating: "happy", emoji: "😊", label: "Happy" },
  { rating: "neutral", emoji: "😐", label: "Neutral" },
  { rating: "unhappy", emoji: "🙁", label: "Not happy" },
];

function time(iso: string) {
  return new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
}

export default function MessageBubble({ m, onFeedback, onReport, onAsk, showFollowUps, showDetails }: {
  m: UIMessage;
  onFeedback: (m: UIMessage, r: Rating) => void;
  onReport: (m: UIMessage, reason: string) => Promise<boolean>;
  onAsk: (text: string) => void;
  showFollowUps: boolean;
  showDetails: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState("");
  const [reported, setReported] = useState(false);

  if (m.role === "user") {
    return (
      <div className="rise flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-wa-bubble px-3 py-2 shadow-sm sm:max-w-[70%]">
          {m.meta?.attachment && (
            <div className="mb-1 flex items-center gap-1 rounded-md bg-black/5 px-2 py-1 text-xs text-ink-2 dark:bg-white/10">
              <span aria-hidden>📎</span> <span className="truncate">{m.meta.attachment}</span>
            </div>
          )}
          <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">{m.content}</p>
          <p className="mt-0.5 flex items-center justify-end gap-1 text-[11px] text-muted">
            {time(m.createdAt)}
            {!m.id.startsWith("tmp-") && <span className="text-sky-500" aria-label="delivered">✓✓</span>}
          </p>
        </div>
      </div>
    );
  }

  const meta = m.meta ?? {};
  const canRate = !m.pending && !m.error && !m.id.startsWith("tmp-");
  const followUps = meta.followUps ?? [];

  async function copy() {
    try { await navigator.clipboard.writeText(m.content); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* no clipboard */ }
  }

  return (
    <div className="rise flex justify-start">
      <div className="w-full max-w-[94%] space-y-2 sm:max-w-[80%]">
        <div className="rounded-2xl rounded-tl-sm bg-panel px-3 py-2 shadow-sm">
          {m.content ? <Markdown text={m.content} /> : null}
          {m.pending && (
            <div className="py-1 text-sm text-muted" aria-live="polite">
              <div className="flex items-center gap-2">
                <span className="flex gap-0.5" aria-hidden>
                  <span className="dot h-1.5 w-1.5 rounded-full bg-muted" />
                  <span className="dot h-1.5 w-1.5 rounded-full bg-muted" />
                  <span className="dot h-1.5 w-1.5 rounded-full bg-muted" />
                </span>
                <span>{m.status || "Typing…"}</span>
              </div>
              {showDetails && <LiveSteps plan={meta.plan} steps={meta.steps} />}
              {!m.content && <div className="shimmer mt-2 h-3 w-3/4 rounded" />}
            </div>
          )}
          {m.error && <p role="alert" className="mt-1 rounded-md bg-red-50 px-2 py-1 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">{m.error}</p>}
          {!m.pending && !m.error && (
            <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-muted">
              <span className="inline-flex items-center gap-1" title="Written by an AI model. Facts are checked against the Alumnx Knowledge Base.">
                <span aria-hidden>✨</span> AI-generated
                {meta.groundingAction === "pass" || meta.groundingAction === "retry_pass" ? <span className="text-wa-teal">· fact-checked</span> : null}
              </span>
              <span className="flex items-center gap-2">
                {m.content && (
                  <button type="button" onClick={copy} className="rounded px-1 hover:text-ink" aria-label="Copy answer">
                    {copied ? "Copied" : "Copy"}
                  </button>
                )}
                {time(m.createdAt)}
              </span>
            </div>
          )}
        </div>

        {m.jobs && m.jobs.length > 0 && (
          <div className="grid gap-2 sm:grid-cols-2">
            {m.jobs.map((j, i) => <JobCard key={j.id} job={j} rank={i + 1} />)}
          </div>
        )}

        {!m.pending && (m.citations?.length || (showDetails && meta.usage) || canRate) ? (
          <div className="space-y-1.5 px-1">
            {m.citations && m.citations.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-xs text-muted">Sources:</span>
                {[...new Map(m.citations.map((c) => [c.section, c])).values()].map((c) => (
                  <span key={c.id} title={showDetails ? `KB chunk ${c.id}` : undefined} className="rounded-full bg-panel/80 px-2 py-0.5 text-xs text-ink-2 ring-1 ring-line">
                    📚 {c.section}
                  </span>
                ))}
              </div>
            )}

            {showDetails && (
              <AgentTrace plan={meta.plan} steps={meta.steps} usage={meta.usage} ttfwMs={meta.ttfwMs}
                groundingAction={meta.groundingAction} guardrails={meta.guardrails} />
            )}

            {canRate && (
              <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Your feedback">
                <span className="text-xs text-muted">Your feedback:</span>
                {FEEDBACK.map((f) => {
                  const on = m.feedback === f.rating;
                  return (
                    <button key={f.rating} type="button" aria-pressed={on} onClick={() => onFeedback(m, f.rating)}
                      className={`rounded-full px-2 py-0.5 text-xs ring-1 transition ${on
                        ? "bg-wa-teal text-white ring-wa-teal"
                        : "bg-panel/80 text-ink-2 ring-line hover:bg-panel"}`}>
                      <span aria-hidden>{f.emoji}</span> {f.label}
                    </button>
                  );
                })}
                {!reported ? (
                  <button type="button" onClick={() => setReporting((x) => !x)} aria-expanded={reporting}
                    className="ml-1 rounded-full px-2 py-0.5 text-xs text-muted hover:text-red-600">⚑ Report</button>
                ) : <span className="ml-1 text-xs text-muted">Reported, thank you</span>}
              </div>
            )}
            {reporting && !reported && (
              <form className="rise flex gap-1" onSubmit={async (e) => {
                e.preventDefault();
                if (await onReport(m, reason.trim() || "No reason given")) { setReported(true); setReporting(false); }
              }}>
                <label htmlFor={`r-${m.key}`} className="sr-only">What is wrong with this answer?</label>
                <input id={`r-${m.key}`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} autoFocus
                  placeholder="What is wrong? (wrong fact, unsafe, off-topic…)"
                  className="min-w-0 flex-1 rounded-full border border-line bg-panel px-3 py-1 text-xs outline-none focus:ring-2 focus:ring-wa-teal/40" />
                <button type="submit" className="rounded-full bg-red-600 px-3 py-1 text-xs font-medium text-white hover:bg-red-700">Send report</button>
              </form>
            )}

            {showFollowUps && followUps.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1" aria-label="Suggested follow-up questions">
                {followUps.map((q) => (
                  <button key={q} type="button" onClick={() => onAsk(q)}
                    className="rise rounded-full border border-wa-teal/40 bg-panel/90 px-3 py-1 text-xs text-wa-teal hover:bg-accent-soft dark:text-emerald-300">
                    {q}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
