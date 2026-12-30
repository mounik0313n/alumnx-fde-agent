import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getSession } from "@/server/auth/session";
import { getConversationDetail } from "@/server/dashboard/queries";
import { fmtInt, fmtMs, fmtUsd } from "@/lib/format";
import Markdown from "@/components/chat/Markdown";

const RATING: Record<string, string> = { happy: "😊 Happy", neutral: "😐 Neutral", unhappy: "🙁 Not happy" };

export default async function ConversationDrilldown({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");
  const { id } = await params;
  const c = await getConversationDetail(id);
  if (!c) notFound();

  return (
    <div className="min-h-dvh px-3 py-3 sm:px-5">
      <header className="glass sticky top-3 z-10 mx-auto max-w-5xl rounded-[1.75rem] px-4 py-3">
        <div className="flex items-center gap-3">
          <Link href="/dashboard" aria-label="Back to dashboard" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink text-app">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden><path d="M15 6l-6 6 6 6" /></svg>
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-xl font-medium tracking-tight text-ink">{c.title}</h1>
            <p className="text-xs text-muted">
              {c.username} · {c.messages.length} messages · {fmtUsd(c.totalCostUsd)} · started {new Date(c.createdAt).toLocaleString("en-IN")}
            </p>
          </div>
        </div>
      </header>
      <main className="mx-auto mt-3 max-w-5xl space-y-3">
        {c.messages.length === 0 && <p className="text-center text-sm text-muted">No messages in this conversation.</p>}
        {c.messages.map((m) => {
          const tokens = m.stages.reduce((a, s) => a + s.inputTokens + s.outputTokens + s.thinkingTokens, 0);
          const cost = m.stages.reduce((a, s) => a + s.costUsd, 0);
          return (
            <article key={m.id} className={`rise rounded-[1.5rem] p-5 ${m.role === "user" ? "ml-auto max-w-[85%] bg-ink text-app" : "glass"}`}>
              <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold uppercase tracking-[.12em] opacity-70">{m.role}</span>
                <span className="opacity-60">{new Date(m.createdAt).toLocaleString("en-IN")}</span>
                {m.category && <span className="rounded-full bg-accent-soft px-2 py-0.5 text-accent-ink">{m.category}</span>}
                {m.attachment && <span className="rounded-full bg-app/10 px-2 py-0.5">📎 {m.attachment}</span>}
                {m.ttfwMs !== null && <span className="opacity-70">first word {fmtMs(m.ttfwMs)}</span>}
                {m.grounded === false && <span className="rounded-full bg-red-100 px-2 py-0.5 text-red-800">grounding failed, rewritten</span>}
                {m.feedback && <span className="rounded-full px-2 py-0.5 ring-1 ring-current/20">Human: {RATING[m.feedback.rating] ?? m.feedback.rating}</span>}
                {m.sentiment && (
                  <span className="rounded-full px-2 py-0.5 ring-1 ring-current/20">
                    AI sentiment: {m.sentiment.label} ({(m.sentiment.confidence * 100).toFixed(0)}%)
                  </span>
                )}
              </div>
              {m.role === "assistant"
                ? <div className="break-words text-[15px] leading-relaxed"><Markdown text={m.content} /></div>
                : <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">{m.content}</p>}
              {m.feedback?.comment && <p className="mt-2 text-sm italic opacity-80">“{m.feedback.comment}”</p>}
              {m.stages.length > 0 && (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-xs tabular-nums">
                    <thead className="text-left text-muted">
                      <tr><th className="pr-3 font-medium">Stage</th><th className="pr-3 font-medium">Model</th>
                        <th className="pr-3 text-right font-medium">In</th><th className="pr-3 text-right font-medium">Out</th>
                        <th className="pr-3 text-right font-medium">Thinking</th><th className="pr-3 text-right font-medium">Cost</th>
                        <th className="text-right font-medium">Latency</th></tr>
                    </thead>
                    <tbody>
                      {m.stages.map((s, i) => (
                        <tr key={i} className="border-t border-line/60">
                          <td className="pr-3">{s.stage}</td><td className="pr-3 text-muted">{s.model}</td>
                          <td className="pr-3 text-right">{fmtInt(s.inputTokens)}</td>
                          <td className="pr-3 text-right">{fmtInt(s.outputTokens)}</td>
                          <td className="pr-3 text-right">{fmtInt(s.thinkingTokens)}</td>
                          <td className="pr-3 text-right">{fmtUsd(s.costUsd)}</td>
                          <td className="text-right">{fmtMs(s.latencyMs)}</td>
                        </tr>
                      ))}
                      <tr className="border-t border-line font-semibold">
                        <td className="pr-3" colSpan={2}>Total</td><td className="pr-3 text-right" colSpan={3}>{fmtInt(tokens)} tokens</td>
                        <td className="pr-3 text-right">{fmtUsd(cost)}</td><td />
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </article>
          );
        })}
      </main>
    </div>
  );
}
