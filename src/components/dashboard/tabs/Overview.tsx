import type { DashboardData, Range } from "@/server/dashboard/queries";
import { fmtInt, fmtMs, fmtUsd, relTime } from "@/lib/format";
import { RANGE_LABEL, pct, pretty, Tile, Big, Bars, HourStrip, TokensChart } from "../parts";

export default function Overview({ d, range, now }: { d: DashboardData; range: Range; now: number }) {
  const k = d.kpis;
  const happy = pct(d.human.happy, d.human.total);
  const positive = pct(d.ai.positive, d.ai.total);
  return (
    <div className="grid grid-flow-row-dense gap-3 md:grid-cols-2 lg:grid-cols-12">
      <Tile dark className="relative overflow-hidden md:col-span-2 lg:col-span-5">
        <div aria-hidden className="orb float absolute -bottom-16 -right-10 h-44 w-44 rounded-full opacity-90" />
        <p className="text-sm text-app/60">Conversations</p>
        <p className="display mt-2 text-7xl font-medium tabular-nums">{fmtInt(k.conversations)}</p>
        <p className="relative mt-3 text-sm text-app/60">{fmtInt(k.messages)} messages · {fmtInt(k.answers)} answers · {d.ops.activeUsersToday} active today</p>
      </Tile>
      <Tile title="Spend" hint={RANGE_LABEL[range]} className="lg:col-span-3">
        <Big value={fmtUsd(k.totalCostUsd)} sub={`${fmtUsd(k.avgCostPerAnswerUsd)} per answer`} />
        <p className="mt-4 text-xs text-muted">Today {fmtUsd(d.ops.budget.spentTodayUsd)} across all users</p>
      </Tile>
      <Tile title="Satisfaction" className="lg:col-span-4">
        <div className="grid grid-cols-2 gap-3">
          <div><p className="text-xs text-muted">Human provided</p><p className="display mt-1 text-4xl font-medium">{d.human.total ? `${happy}%` : "–"}</p><p className="text-xs text-muted">happy · {d.human.total} ratings</p></div>
          <div><p className="text-xs text-muted">AI evaluated</p><p className="display mt-1 text-4xl font-medium">{d.ai.total ? `${positive}%` : "–"}</p><p className="text-xs text-muted">positive · {d.ai.total} scored</p></div>
        </div>
      </Tile>

      <Tile title={`Tokens per ${range === "24h" || d.bucket === "hour" ? "hour" : "day"}`} className="md:col-span-2 lg:col-span-8"><TokensChart d={d} range={range} /></Tile>
      <Tile title="Question types" className="lg:col-span-4">
        <Bars rows={d.categories.slice(0, 6).map((c) => ({ label: pretty(c.category), value: c.count }))} />
      </Tile>

      <Tile title="When people ask" hint="questions by hour, IST" className="md:col-span-2 lg:col-span-8"><HourStrip byHour={d.byHour} /></Tile>
      <Tile title="Health" className="lg:col-span-4">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
          <div><dt className="text-xs text-muted">First word p50</dt><dd className="text-xl font-medium tabular-nums">{fmtMs(k.p50TtfwMs)}</dd></div>
          <div><dt className="text-xs text-muted">First word p95</dt><dd className="text-xl font-medium tabular-nums">{fmtMs(k.p95TtfwMs)}</dd></div>
          <div><dt className="text-xs text-muted">Declined, unverified</dt><dd className="text-xl font-medium tabular-nums">{d.ops.refusedRate === null ? "–" : `${Math.round(d.ops.refusedRate * 100)}%`}</dd></div>
          <div><dt className="text-xs text-muted">Background jobs</dt><dd className="text-xl font-medium tabular-nums">{d.ops.worker.pending} <span className="text-sm text-muted">queued</span>{d.ops.worker.failed > 0 && <span className="text-sm text-red-500"> · {d.ops.worker.failed} failed</span>}</dd></div>
        </dl>
        <p className="mt-3 text-[11px] text-muted">Updated {relTime(d.generatedAt, now || Date.parse(d.generatedAt))}</p>
      </Tile>
    </div>
  );
}
