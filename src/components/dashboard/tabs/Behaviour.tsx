import type { DashboardData, Range } from "@/server/dashboard/queries";
import { fmtInt } from "@/lib/format";
import { pct, pretty, Tile, Bars, Empty } from "../parts";

function Funnel({ steps }: { steps: { label: string; value: number }[] }) {
  const max = Math.max(...steps.map((s) => s.value), 1);
  return (
    <ol className="space-y-2">
      {steps.map((s, i) => (
        <li key={s.label} className="flex items-center gap-3">
          <span className="w-28 shrink-0 text-[13px] text-ink-2 sm:w-36">{s.label}</span>
          <span className="relative h-8 flex-1 overflow-hidden rounded-xl bg-line/50">
            <span className="barin absolute inset-y-0 left-0 rounded-xl" style={{ width: `${Math.max(3, (s.value / max) * 100)}%`, animationDelay: `${i * 80}ms`,
              background: i === 0 ? "var(--ink)" : `color-mix(in srgb, var(--accent) ${100 - i * 18}%, transparent)` }} />
            <span className="absolute inset-y-0 left-3 flex items-center text-sm font-medium tabular-nums mix-blend-difference text-white">{fmtInt(s.value)}</span>
          </span>
          <span className="w-10 shrink-0 text-right text-xs tabular-nums text-muted">{i === 0 ? "" : `${pct(s.value, steps[i - 1].value)}%`}</span>
        </li>
      ))}
    </ol>
  );
}

function SentimentTrend({ d, range }: { d: DashboardData; range: Range }) {
  const rows = d.behaviour.sentimentTrend;
  if (!rows.length) return <Empty text="No sentiment scored in this range." />;
  const hourly = range === "24h" || d.bucket === "hour";
  const label = (b: string) => new Date(b + ":00Z").toLocaleString("en-IN", hourly
    ? { hour: "numeric", timeZone: "Asia/Kolkata" } : { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
  const max = Math.max(...rows.map((r) => r.positive + r.neutral + r.negative), 1);
  return (
    <div>
      <div className="flex h-32 items-end gap-1.5">
        {rows.map((r) => {
          const t = r.positive + r.neutral + r.negative;
          return (
            <div key={r.bucket} className="flex h-full flex-1 flex-col justify-end" title={`${label(r.bucket)}: ${r.positive} positive, ${r.neutral} neutral, ${r.negative} negative`}>
              <div className="flex flex-col overflow-hidden rounded-md" style={{ height: `${(t / max) * 100}%` }}>
                <span style={{ flex: r.positive, background: "var(--accent)" }} />
                <span style={{ flex: r.neutral, background: "color-mix(in srgb, var(--ink) 25%, transparent)" }} />
                <span style={{ flex: r.negative, background: "var(--ink)" }} />
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-muted"><span>{label(rows[0].bucket)}</span><span>{label(rows[rows.length - 1].bucket)}</span></div>
      <p className="mt-2 flex gap-3 text-[11px] text-muted">
        <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-accent" />positive</span>
        <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-ink/25" />neutral</span>
        <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-ink" />negative</span>
      </p>
    </div>
  );
}

export default function Behaviour({ d, range }: { d: DashboardData; range: Range }) {
  const b = d.behaviour;
  const totalConvs = b.depth.one + b.depth.twoThree + b.depth.fourSeven + b.depth.eightPlus;
  return (
    <div className="grid grid-flow-row-dense gap-3 md:grid-cols-2 lg:grid-cols-12">
      <Tile dark className="lg:col-span-4">
        <p className="text-sm text-app/60">Single-question chats</p>
        <p className="display mt-2 text-6xl font-medium tabular-nums">{totalConvs ? `${pct(b.depth.one, totalConvs)}%` : "–"}</p>
        <p className="mt-2 text-sm text-app/60">left after one answer · avg {b.depth.avgTurns === null ? "–" : b.depth.avgTurns.toFixed(1)} questions per chat</p>
      </Tile>
      <Tile title="Engagement" className="md:col-span-2 lg:col-span-8">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <div><p className="text-xs text-muted">Returning users</p><p className="display mt-1 text-3xl font-medium">{b.users.total ? `${pct(b.users.returning, b.users.total)}%` : "–"}</p><p className="text-xs text-muted">{b.users.returning} of {b.users.total} came back another day</p></div>
          <div><p className="text-xs text-muted">Rate their answers</p><p className="display mt-1 text-3xl font-medium">{b.ratingRate === null ? "–" : `${Math.round(b.ratingRate * 100)}%`}</p><p className="text-xs text-muted">of answers get a rating</p></div>
          <div><p className="text-xs text-muted">Resume uploads</p><p className="display mt-1 text-3xl font-medium">{fmtInt(b.funnel.uploads)}</p><p className="text-xs text-muted">in this range</p></div>
        </div>
        <div className="mt-5">
          <p className="mb-2 text-xs text-muted">Conversation depth (questions per chat)</p>
          <div className="flex h-3 overflow-hidden rounded-full bg-line/50">
            {[["1", b.depth.one, "var(--ink)"], ["2–3", b.depth.twoThree, "var(--accent)"], ["4–7", b.depth.fourSeven, "color-mix(in srgb, var(--accent) 60%, transparent)"], ["8+", b.depth.eightPlus, "color-mix(in srgb, var(--accent) 30%, transparent)"]]
              .map(([l, v, c]) => <span key={String(l)} className="barin" title={`${l}: ${v}`} style={{ width: `${totalConvs ? (Number(v) / totalConvs) * 100 : 0}%`, background: String(c) }} />)}
          </div>
          <p className="mt-1.5 flex flex-wrap gap-x-4 text-[11px] text-muted">
            <span>1 question: {b.depth.one}</span><span>2–3: {b.depth.twoThree}</span><span>4–7: {b.depth.fourSeven}</span><span>8+: {b.depth.eightPlus}</span>
          </p>
        </div>
      </Tile>

      <Tile title="What people come for" hint="type of the first question" className="lg:col-span-4">
        <Bars rows={b.firstIntent.map((c) => ({ label: pretty(c.category), value: c.count }))} />
      </Tile>
      <Tile title="Where they go next" hint="topic changes inside a chat" className="lg:col-span-4">
        {b.transitions.length === 0 ? <Empty text="No topic changes yet." /> : (
          <ul className="space-y-2">
            {b.transitions.map((t) => (
              <li key={t.from + t.to} className="flex items-center gap-2 text-[13px]">
                <span className="truncate rounded-full bg-panel/70 px-2.5 py-1 text-ink-2 ring-1 ring-line/60">{pretty(t.from)}</span>
                <span aria-hidden className="text-accent">→</span>
                <span className="truncate rounded-full bg-ink px-2.5 py-1 text-app">{pretty(t.to)}</span>
                <span className="ml-auto shrink-0 tabular-nums text-muted">{t.count}</span>
              </li>
            ))}
          </ul>
        )}
      </Tile>
      <Tile title="Resume to jobs funnel" className="lg:col-span-4">
        <Funnel steps={[
          { label: "Resumes uploaded", value: b.funnel.uploads },
          { label: "Answers with jobs", value: b.funnel.jobAnswers },
          { label: "Job answers rated", value: b.funnel.ratedJobAnswers },
          { label: "Rated happy", value: b.funnel.happyJobAnswers },
        ]} />
        <p className="mt-3 text-[11px] text-muted">Answers with jobs also include keyword searches without a resume.</p>
      </Tile>

      <Tile title="Mood over time" hint="AI-evaluated sentiment of questions" className="md:col-span-2 lg:col-span-12"><SentimentTrend d={d} range={range} /></Tile>
    </div>
  );
}
