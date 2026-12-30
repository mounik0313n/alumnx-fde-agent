import type { DashboardData, Range } from "@/server/dashboard/queries";
import { fmtInt, fmtUsd } from "@/lib/format";
import { Tile, Ring, Bars, Empty, Countdown, TokensChart } from "../parts";

export default function Usage({ d, range, now }: { d: DashboardData; range: Range; now: number }) {
  const b = d.ops.budget;
  const gen = d.ops.quota.filter((q) => q.rpd !== null);
  return (
    <div className="grid grid-flow-row-dense gap-3 md:grid-cols-2 lg:grid-cols-12">
      {d.ops.relay ? (
        <Tile title="Alumnx key budget" hint="this month" className="md:col-span-2 lg:col-span-8">
          <p className="-mt-2 mb-3 text-xs text-muted">Counted by the Alumnx relay. Resets on the 1st. Limit: {gen[0]?.rpm ?? 30} requests a minute.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl bg-panel/50 p-3 ring-1 ring-line/50">
              <Ring value={d.ops.relay.spentUsd} max={d.ops.relay.budgetUsd} size={74} label="Spent"
                sub={`${fmtUsd(d.ops.relay.spentUsd)} of ${fmtUsd(d.ops.relay.budgetUsd)} · ${fmtUsd(d.ops.relay.remainingUsd)} left`} />
            </div>
            <div className="rounded-2xl bg-panel/50 p-3 ring-1 ring-line/50">
              <p className="text-xs text-muted">Requests through the relay</p>
              <p className="mt-1 text-2xl font-medium tabular-nums text-ink">{fmtInt(d.ops.relay.requests)}</p>
              <p className="mt-1 text-xs text-muted">{gen.map((q) => `${q.model}: ${q.lastMinute} / ${q.rpm} this minute`).join(" · ") || "No calls this minute."}</p>
            </div>
          </div>
        </Tile>
      ) : (
      <Tile title="Gemini quota today" className="md:col-span-2 lg:col-span-8">
        <p className="-mt-2 mb-3 text-xs text-muted">Free tier: {gen[0]?.rpd ?? 500} requests a day and {gen[0]?.rpm ?? 15} a minute per model. Resets in <Countdown to={d.ops.quotaResetsAt} now={now || Date.parse(d.generatedAt)} /> (midnight Pacific). Counts calls this app logged; rejected calls are not counted.</p>
        {d.ops.quota.length === 0 ? <Empty text="No model calls today." /> : (
          <div className="grid gap-4 sm:grid-cols-2">
            {d.ops.quota.map((q) => (
              <div key={q.model} className="rounded-2xl bg-panel/50 p-3 ring-1 ring-line/50">
                <Ring value={q.today} max={q.rpd} size={74} label={q.model}
                  sub={q.rpd === null ? `${fmtInt(q.today)} calls today · separate limit` : `${fmtInt(q.today)} / ${fmtInt(q.rpd)} today · ${q.lastMinute} / ${q.rpm} this minute`} />
              </div>
            ))}
          </div>
        )}
      </Tile>
      )}
      <Tile title="Budget today" hint="IST day" className="lg:col-span-4">
        <Ring value={b.topUserTodayUsd} max={b.capPerUserUsd} label="Busiest account vs cap"
          sub={`${fmtUsd(b.topUserTodayUsd)} of ${fmtUsd(b.capPerUserUsd)} per account`} />
        <p className="mt-4 text-sm text-ink-2">All users today: <span className="font-medium text-ink">{fmtUsd(b.spentTodayUsd)}</span></p>
        <p className="mt-1 text-xs text-muted">An account that hits its cap is asked to come back after midnight IST.</p>
      </Tile>

      <Tile title={`Tokens per ${range === "24h" || d.bucket === "hour" ? "hour" : "day"}`} className="md:col-span-2 lg:col-span-7"><TokensChart d={d} range={range} /></Tile>
      <Tile title="Cost by stage" hint="calls · cost" className="lg:col-span-5">
        <Bars rows={d.byStage.map((s) => ({ label: s.stage, value: s.calls, note: fmtUsd(s.costUsd) }))} />
      </Tile>
      <Tile title="Cost by model" className="md:col-span-2 lg:col-span-12">
        {d.byModel.length === 0 ? <Empty /> : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {d.byModel.map((m) => (
              <div key={m.model} className="rounded-2xl bg-panel/50 p-3 ring-1 ring-line/50">
                <p className="truncate text-xs text-muted">{m.model}</p>
                <p className="mt-1 text-2xl font-medium tabular-nums text-ink">{fmtUsd(m.costUsd)}</p>
                <p className="text-xs text-muted">{fmtInt(m.calls)} calls · {fmtInt(m.tokens)} tokens</p>
              </div>
            ))}
          </div>
        )}
      </Tile>
    </div>
  );
}
