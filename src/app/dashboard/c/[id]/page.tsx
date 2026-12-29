import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getSession } from "@/server/auth";
import { getConversationDetail } from "@/server/dashboard";
import { fmtInt, fmtMs, fmtUsd } from "@/components/format";

const RATING: Record<string, string> = { happy: "😊 Happy", neutral: "😐 Neutral", unhappy: "🙁 Not happy" };

export default async function ConversationDrilldown({ params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "admin") redirect("/");
  const { id } = await params;
  const c = await getConversationDetail(id);
  if (!c) notFound();

  return (
    <div className="min-h-dvh bg-[#f0f2f5]">
      <header className="bg-wa-dark text-white">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-3">
          <Link href="/dashboard" className="rounded-full px-2 py-1 text-sm hover:bg-white/10">← Dashboard</Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-semibold">{c.title}</h1>
            <p className="text-xs text-white/80">
              {c.username} · {c.messages.length} messages · {fmtUsd(c.totalCostUsd)} · started {new Date(c.createdAt).toLocaleString("en-IN")}
            </p>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-3 px-4 py-4">
        {c.messages.length === 0 && <p className="text-center text-sm text-gray-500">No messages in this conversation.</p>}
        {c.messages.map((m) => {
          const tokens = m.stages.reduce((a, s) => a + s.inputTokens + s.outputTokens + s.thinkingTokens, 0);
          const cost = m.stages.reduce((a, s) => a + s.costUsd, 0);
          return (
            <article key={m.id} className={`rounded-xl p-4 shadow-sm ${m.role === "user" ? "bg-wa-bubble" : "bg-white"}`}>
              <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold uppercase tracking-wide text-gray-700">{m.role}</span>
                <span className="text-gray-500">{new Date(m.createdAt).toLocaleString("en-IN")}</span>
                {m.category && <span className="rounded-full bg-[#e7f3f1] px-2 py-0.5 text-wa-dark">{m.category}</span>}
                {m.attachment && <span className="rounded-full bg-black/5 px-2 py-0.5">📎 {m.attachment}</span>}
                {m.ttfwMs !== null && <span className="text-gray-600">first word {fmtMs(m.ttfwMs)}</span>}
                {m.grounded === false && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-900">grounding failed, rewritten</span>}
                {m.feedback && <span className="rounded-full bg-white px-2 py-0.5 ring-1 ring-gray-300">Human: {RATING[m.feedback.rating] ?? m.feedback.rating}</span>}
                {m.sentiment && (
                  <span className="rounded-full bg-white px-2 py-0.5 ring-1 ring-gray-300">
                    AI sentiment: {m.sentiment.label} ({(m.sentiment.confidence * 100).toFixed(0)}%)
                  </span>
                )}
              </div>
              <p className="whitespace-pre-wrap break-words text-sm text-gray-900">{m.content}</p>
              {m.feedback?.comment && <p className="mt-2 text-sm italic text-gray-700">“{m.feedback.comment}”</p>}
              {m.stages.length > 0 && (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-xs tabular-nums">
                    <thead className="text-left text-gray-500">
                      <tr><th className="pr-3 font-medium">Stage</th><th className="pr-3 font-medium">Model</th>
                        <th className="pr-3 text-right font-medium">In</th><th className="pr-3 text-right font-medium">Out</th>
                        <th className="pr-3 text-right font-medium">Thinking</th><th className="pr-3 text-right font-medium">Cost</th>
                        <th className="text-right font-medium">Latency</th></tr>
                    </thead>
                    <tbody>
                      {m.stages.map((s, i) => (
                        <tr key={i} className="border-t border-gray-100">
                          <td className="pr-3">{s.stage}</td><td className="pr-3 text-gray-600">{s.model}</td>
                          <td className="pr-3 text-right">{fmtInt(s.inputTokens)}</td>
                          <td className="pr-3 text-right">{fmtInt(s.outputTokens)}</td>
                          <td className="pr-3 text-right">{fmtInt(s.thinkingTokens)}</td>
                          <td className="pr-3 text-right">{fmtUsd(s.costUsd)}</td>
                          <td className="text-right">{fmtMs(s.latencyMs)}</td>
                        </tr>
                      ))}
                      <tr className="border-t border-gray-200 font-semibold">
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
