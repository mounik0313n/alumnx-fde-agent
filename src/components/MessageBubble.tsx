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
        <div className="max-w-[85%] rounded-[1.35rem] rounded-br-md bg-ink px-4 py-2.5 text-app shadow-[0_10px_30px_-16px_rgba(0,0,0,.5)] sm:max-w-[70%]">
          {m.meta?.attachment && (
            <div className="mb-1.5 flex items-center gap-1.5 rounded-full bg-app/10 px-2.5 py-1 text-xs text-app/80">
              <span aria-hidden>📎</span> <span className="truncate">{m.meta.attachment}</span>
            </div>
          )}
          <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">{m.content}</p>
          <p className="mt-0.5 flex items-center justify-end gap-1 text-[11px] text-app/55">
            {time(m.createdAt)}
            {!m.id.startsWith("tmp-") && <span className="text-accent" aria-label="delivered">✓✓</span>}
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

  const verified = meta.groundingAction === "pass" || meta.groundingAction === "retry_pass";
  // "3.1 Our programs and curriculum > AI FDE Accelerator" -> "AI FDE Accelerator"
  const sources = [...new Set((m.citations ?? []).map((c) => c.section.split(">").pop()!.trim()))];

  return (
    <div className="rise flex justify-start">
      <div className="group w-full max-w-[94%] space-y-1.5 sm:max-w-[78%]">
        <div className="relative rounded-[1.35rem] rounded-bl-md bg-panel/90 px-4 pb-2 pt-2.5 shadow-[0_10px_30px_-18px_rgba(60,40,20,.35)] ring-1 ring-line/60 backdrop-blur">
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
            </div>
          )}
          {m.error && <p role="alert" className="mt-1 rounded-md bg-red-50 px-2 py-1 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">{m.error}</p>}
          {!m.pending && !m.error && (
            <div className="mt-0.5 flex items-center justify-end gap-1.5 text-[11px] text-muted">
              {m.content && (
                <button type="button" onClick={copy} aria-label={copied ? "Copied" : "Copy answer"} title={copied ? "Copied" : "Copy"}
                  className="rounded p-0.5 opacity-0 transition hover:text-ink focus:opacity-100 group-hover:opacity-100">
                  {copied ? "✓" : (
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 012-2h10" /></svg>
                  )}
                </button>
              )}
              {verified && (
                <span className="text-wa-teal" title="Checked against the Alumnx Knowledge Base" aria-label="Checked against the Alumnx Knowledge Base">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z" /><path d="M9 12l2 2 4-4" /></svg>
                </span>
              )}
              <span>{time(m.createdAt)}</span>
            </div>
          )}
        </div>

        {m.jobs && m.jobs.length > 0 && (
          <div className="grid gap-2 sm:grid-cols-2">
            {m.jobs.map((j, i) => <JobCard key={j.id} job={j} rank={i + 1} />)}
          </div>
        )}

        {!m.pending && (sources.length > 0 || canRate) && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-xs text-muted">
            {sources.map((src) => (
              <span key={src} className="inline-flex max-w-[16rem] items-center gap-1 truncate" title={`Source: ${src} (Alumnx Knowledge Base)`}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M4 19.5A2.5 2.5 0 016.5 17H20V3H6.5A2.5 2.5 0 004 5.5v14z" /></svg>
                <span className="truncate">{src}</span>
              </span>
            ))}
            {canRate && (
              <span className="ml-auto flex items-center gap-0.5" role="group" aria-label="Rate this answer">
                {FEEDBACK.map((f) => {
                  const on = m.feedback === f.rating;
                  return (
                    <button key={f.rating} type="button" aria-pressed={on} aria-label={f.label} title={f.label}
                      onClick={() => onFeedback(m, f.rating)}
                      className={`rounded-full px-1.5 py-0.5 text-sm leading-none transition ${on
                        ? "bg-accent-soft ring-1 ring-wa-teal/50"
                        : "opacity-60 grayscale hover:opacity-100 hover:grayscale-0"}`}>
                      <span aria-hidden>{f.emoji}</span>
                    </button>
                  );
                })}
                {!reported ? (
                  <button type="button" onClick={() => setReporting((x) => !x)} aria-expanded={reporting} aria-label="Report this answer" title="Report"
                    className="rounded-full px-1.5 py-0.5 opacity-60 hover:text-red-600 hover:opacity-100">⚑</button>
                ) : <span className="px-1" title="Reported, thank you">⚑ sent</span>}
              </span>
            )}
          </div>
        )}
        {reporting && !reported && (
          <form className="rise flex gap-1 px-1" onSubmit={async (e) => {
            e.preventDefault();
            if (await onReport(m, reason.trim() || "No reason given")) { setReported(true); setReporting(false); }
          }}>
            <label htmlFor={`r-${m.key}`} className="sr-only">What is wrong with this answer?</label>
            <input id={`r-${m.key}`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} autoFocus
              placeholder="What's wrong with this answer?"
              className="min-w-0 flex-1 rounded-full border border-line bg-panel px-3 py-1 text-xs outline-none focus:ring-2 focus:ring-wa-teal/40" />
            <button type="submit" className="rounded-full bg-red-600 px-3 py-1 text-xs font-medium text-white hover:bg-red-700">Report</button>
          </form>
        )}

        {showDetails && !m.pending && (
          <div className="px-1">
            <AgentTrace plan={meta.plan} steps={meta.steps} usage={meta.usage} ttfwMs={meta.ttfwMs} model={meta.model} promptVersion={meta.promptVersion}
              groundingAction={meta.groundingAction} guardrails={meta.guardrails} />
          </div>
        )}

        {showFollowUps && followUps.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-1 pt-0.5" aria-label="Suggested questions">
            {followUps.map((q) => (
              <button key={q} type="button" onClick={() => onAsk(q)}
                className="rise rounded-full bg-panel/70 px-3.5 py-1.5 text-[13px] text-ink-2 ring-1 ring-line transition hover:bg-ink hover:text-app hover:ring-ink">
                {q}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
