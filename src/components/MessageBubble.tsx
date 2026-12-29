"use client";

import type { ChatMessage } from "@/server/types";
import Markdown from "./Markdown";
import JobCard from "./JobCard";
import { fmtInt, fmtMs, fmtUsd } from "./format";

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

export default function MessageBubble({ m, onFeedback }: { m: UIMessage; onFeedback: (m: UIMessage, r: Rating) => void }) {
  if (m.role === "user") {
    return (
      <div className="flex justify-end">
        <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-wa-bubble px-3 py-2 shadow-sm sm:max-w-[70%]">
          {m.meta?.attachment && (
            <div className="mb-1 flex items-center gap-1 rounded-md bg-black/5 px-2 py-1 text-xs text-gray-700">
              <span aria-hidden>📎</span> <span className="truncate">{m.meta.attachment}</span>
            </div>
          )}
          <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">{m.content}</p>
          <p className="mt-0.5 text-right text-[11px] text-gray-500">{time(m.createdAt)}</p>
        </div>
      </div>
    );
  }

  const usage = m.meta?.usage;
  const canRate = !m.pending && !m.error && !m.id.startsWith("tmp-");

  return (
    <div className="flex justify-start">
      <div className="w-full max-w-[92%] space-y-2 sm:max-w-[78%]">
        <div className="rounded-2xl rounded-tl-sm bg-white px-3 py-2 shadow-sm">
          {m.content ? <Markdown text={m.content} /> : null}
          {m.pending && (
            <div className="flex items-center gap-2 py-1 text-sm text-gray-500" aria-live="polite">
              <span className="flex gap-0.5" aria-hidden>
                <span className="dot h-1.5 w-1.5 rounded-full bg-gray-400" />
                <span className="dot h-1.5 w-1.5 rounded-full bg-gray-400" />
                <span className="dot h-1.5 w-1.5 rounded-full bg-gray-400" />
              </span>
              <span>{m.status || "Typing…"}</span>
            </div>
          )}
          {m.error && <p role="alert" className="mt-1 rounded-md bg-red-50 px-2 py-1 text-sm text-red-700">{m.error}</p>}
          {m.meta?.grounded === false && (
            <p className="mt-1 text-xs text-amber-800">
              Checked against the Knowledge Base: parts of the first draft could not be verified, so this answer was rewritten.
            </p>
          )}
          {!m.pending && <p className="mt-0.5 text-right text-[11px] text-gray-500">{time(m.createdAt)}</p>}
        </div>

        {m.jobs && m.jobs.length > 0 && (
          <div className="grid gap-2 sm:grid-cols-2">
            {m.jobs.map((j) => <JobCard key={j.id} job={j} />)}
          </div>
        )}

        {!m.pending && (m.citations?.length || usage || canRate) ? (
          <div className="space-y-1.5 px-1">
            {m.citations && m.citations.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-xs text-gray-600">Sources:</span>
                {[...new Map(m.citations.map((c) => [c.section, c])).values()].map((c) => (
                  <span key={c.id} className="rounded-full bg-white/80 px-2 py-0.5 text-xs text-gray-700 ring-1 ring-gray-300">
                    {c.section}
                  </span>
                ))}
              </div>
            )}

            {usage && (
              <details className="group text-xs text-gray-700">
                <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-full bg-white/80 px-2 py-0.5 ring-1 ring-gray-300 hover:bg-white">
                  {fmtInt(usage.totalTokens)} tokens · {fmtUsd(usage.totalCostUsd)}
                  {m.meta.ttfwMs !== undefined && <> · {fmtMs(m.meta.ttfwMs)} to first word</>}
                  <span aria-hidden className="transition group-open:rotate-180">▾</span>
                </summary>
                <div className="mt-1 overflow-x-auto rounded-lg bg-white p-2 shadow-sm">
                  <table className="w-full text-left text-xs">
                    <thead className="text-gray-500">
                      <tr><th className="pr-2 font-medium">Stage</th><th className="pr-2 font-medium">Model</th>
                        <th className="pr-2 text-right font-medium">In</th><th className="pr-2 text-right font-medium">Out</th>
                        <th className="pr-2 text-right font-medium">Thinking</th><th className="text-right font-medium">Cost</th></tr>
                    </thead>
                    <tbody>
                      {usage.stages.map((s, i) => (
                        <tr key={i} className="border-t border-gray-100">
                          <td className="pr-2">{s.stage}</td><td className="pr-2 text-gray-600">{s.model}</td>
                          <td className="pr-2 text-right tabular-nums">{fmtInt(s.inputTokens)}</td>
                          <td className="pr-2 text-right tabular-nums">{fmtInt(s.outputTokens)}</td>
                          <td className="pr-2 text-right tabular-nums">{fmtInt(s.thinkingTokens)}</td>
                          <td className="text-right tabular-nums">{fmtUsd(s.costUsd)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            )}

            {canRate && (
              <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Your feedback">
                <span className="text-xs text-gray-600">Your feedback:</span>
                {FEEDBACK.map((f) => {
                  const on = m.feedback === f.rating;
                  return (
                    <button key={f.rating} type="button" aria-pressed={on} onClick={() => onFeedback(m, f.rating)}
                      className={`rounded-full px-2 py-0.5 text-xs ring-1 transition ${on
                        ? "bg-wa-teal text-white ring-wa-teal"
                        : "bg-white/80 text-gray-700 ring-gray-300 hover:bg-white"}`}>
                      <span aria-hidden>{f.emoji}</span> {f.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
