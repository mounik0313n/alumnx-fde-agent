import Link from "next/link";
import type { DashboardData } from "@/server/dashboard/queries";
import { fmtInt, relTime } from "@/lib/format";
import { ACCENT, pct, Tile, Ring, Donut, Empty } from "../parts";

export default function Quality({ d, now }: { d: DashboardData; now: number }) {
  const t = now || Date.parse(d.generatedAt);
  const REASON = { off_topic: "declined, off topic", facts_failed: "facts failed the check", unhappy: "user not happy" } as const;
  return (
    <div className="grid grid-flow-row-dense gap-3 md:grid-cols-2 lg:grid-cols-12">
      <Tile title="Human provided" hint="ratings users gave to answers" className="lg:col-span-4">
        {d.human.total === 0 ? <Empty text="No ratings yet." /> : (
          <Donut center={`${pct(d.human.happy, d.human.total)}%`} caption="happy" parts={[
            { label: "😊 Happy", n: d.human.happy, color: ACCENT },
            { label: "😐 Neutral", n: d.human.neutral, color: "color-mix(in srgb, var(--ink) 35%, transparent)" },
            { label: "🙁 Not happy", n: d.human.unhappy, color: "var(--ink)" },
          ]} />
        )}
      </Tile>
      <Tile title="AI evaluated" hint="sentiment of user messages" className="lg:col-span-4">
        {d.ai.total === 0 ? <Empty text="No sentiment scored yet." /> : (
          <Donut center={`${pct(d.ai.positive, d.ai.total)}%`} caption="positive" parts={[
            { label: "Positive", n: d.ai.positive, color: ACCENT },
            { label: "Neutral", n: d.ai.neutral, color: "color-mix(in srgb, var(--ink) 35%, transparent)" },
            { label: "Negative", n: d.ai.negative, color: "var(--ink)" },
          ]} />
        )}
        {d.ai.avgConfidence !== null && <p className="mt-3 text-xs text-muted">Average model confidence {Math.round(d.ai.avgConfidence * 100)}%</p>}
      </Tile>
      <Tile title="Do they agree?" className="lg:col-span-4">
        <Ring value={d.agreement.agree} max={d.agreement.pairs || null} label={d.agreement.rate === null ? "Not enough overlap yet" : "Human and AI agree"}
          sub={d.agreement.pairs ? `${d.agreement.agree} of ${d.agreement.pairs} rated replies` : "Needs a rated reply whose question was also scored"} />
        <p className="mt-4 text-xs text-muted">Happy↔positive, neutral↔neutral, not happy↔negative. Low agreement means the sentiment model needs work.</p>
      </Tile>

      <Tile title="Knowledge gaps" hint="questions the KB couldn't answer well" className="md:col-span-2 lg:col-span-8">
        {d.gaps.length === 0 ? <Empty text="No gaps in this range." /> : (
          <ul className="divide-y divide-line/60">
            {d.gaps.slice(0, 7).map((g, i) => (
              <li key={i} className="flex items-center gap-3 py-2">
                <span className={`h-2 w-2 shrink-0 rounded-full ${g.reason === "unhappy" ? "bg-ink" : g.reason === "facts_failed" ? "bg-red-500" : "bg-accent"}`} aria-hidden />
                <Link href={`/dashboard/c/${g.conversationId}`} className="min-w-0 flex-1 truncate text-sm text-ink hover:underline">{g.question}</Link>
                <span className="hidden shrink-0 text-xs text-muted sm:inline">{REASON[g.reason]}</span>
                <span className="shrink-0 text-xs text-muted">{relTime(g.createdAt, t)}</span>
              </li>
            ))}
          </ul>
        )}
      </Tile>
      <Tile title="Reported answers" className="lg:col-span-4">
        {d.reports.length === 0 ? <Empty text="No reports in this range." /> : (
          <ul className="space-y-2">
            {d.reports.slice(0, 6).map((r) => (
              <li key={r.messageId}>
                <Link href={`/dashboard/c/${r.conversationId}`} className="flex justify-between gap-2 rounded-xl px-2 py-1.5 text-sm hover:bg-panel/60">
                  <span className="truncate text-ink-2">⚑ {r.reason}</span>
                  <span className="shrink-0 text-xs text-muted">{relTime(r.createdAt, t)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-muted">{fmtInt(d.kpis.groundingFailures)} answers had facts rewritten by the check.</p>
      </Tile>
    </div>
  );
}
