"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { DashboardData, Range } from "@/server/dashboard";
import { fmtInt, fmtMs, fmtUsd, relTime } from "./format";
import ThemeToggle from "./ThemeToggle";
import Logo from "./Logo";

const RANGE_LABEL: Record<Range, string> = { "24h": "24h", "7d": "7 days", "30d": "30 days", all: "All" };
const TABS = ["Overview", "Behaviour", "Quality", "Agent", "Usage & quota", "Conversations"] as const;
type Tab = (typeof TABS)[number];
const ACCENT = "var(--accent)";
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const pretty = (s: string) => s.replace(/_/g, " ");

/* ---------- building blocks ---------- */

function Tile({ title, hint, children, className = "", dark = false }: {
  title?: string; hint?: string; children: React.ReactNode; className?: string; dark?: boolean;
}) {
  return (
    <section className={`rise rounded-[1.75rem] p-5 ${dark ? "bg-ink text-app" : "glass"} ${className}`}>
      {title && (
        <header className="mb-3 flex items-baseline justify-between gap-2">
          <h2 className={`text-sm font-medium ${dark ? "text-app/70" : "text-ink-2"}`}>{title}</h2>
          {hint && <span className={`text-[11px] ${dark ? "text-app/50" : "text-muted"}`}>{hint}</span>}
        </header>
      )}
      {children}
    </section>
  );
}

function Big({ value, sub, dark = false }: { value: string; sub?: string; dark?: boolean }) {
  return (
    <div>
      <p className="display text-4xl font-medium tabular-nums">{value}</p>
      {sub && <p className={`mt-1 text-sm ${dark ? "text-app/55" : "text-muted"}`}>{sub}</p>}
    </div>
  );
}

/** Ring gauge: value out of max. Turns red past 90 %. */
function Ring({ value, max, size = 92, label, sub }: { value: number; max: number | null; size?: number; label: string; sub?: string }) {
  const r = 40, c = 2 * Math.PI * r;
  const frac = max ? Math.min(1, value / max) : 0;
  const color = frac >= 0.9 ? "#e5484d" : frac >= 0.7 ? "#f5a524" : ACCENT;
  return (
    <div className="flex items-center gap-3">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg viewBox="0 0 100 100" className="-rotate-90" width={size} height={size} aria-hidden>
          <circle cx="50" cy="50" r={r} fill="none" stroke="var(--line)" strokeWidth="9" />
          {max !== null && (
            <circle cx="50" cy="50" r={r} fill="none" stroke={color} strokeWidth="9" strokeLinecap="round"
              strokeDasharray={`${frac * c} ${c}`} className="grow" style={{ ["--len" as string]: `${frac * c}` }} />
          )}
        </svg>
        <span className="absolute inset-0 flex flex-col items-center justify-center leading-none">
          <span className="text-lg font-semibold tabular-nums text-ink">{max === null ? fmtInt(value) : `${Math.round(frac * 100)}%`}</span>
        </span>
      </div>
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-ink">{label}</p>
        {sub && <p className="text-xs text-muted">{sub}</p>}
      </div>
    </div>
  );
}

/** Donut split with a legend. Used for Human provided vs AI evaluated, kept as two separate charts. */
function Donut({ parts, center, caption }: { parts: { label: string; n: number; color: string }[]; center: string; caption: string }) {
  const total = parts.reduce((a, p) => a + p.n, 0);
  const r = 38, c = 2 * Math.PI * r;
  let acc = 0;
  return (
    <div className="flex items-center gap-5">
      <div className="relative h-32 w-32 shrink-0">
        <svg viewBox="0 0 100 100" className="-rotate-90" aria-hidden>
          <circle cx="50" cy="50" r={r} fill="none" stroke="var(--line)" strokeWidth="12" />
          {total > 0 && parts.map((p) => {
            const len = (p.n / total) * c;
            const el = <circle key={p.label} cx="50" cy="50" r={r} fill="none" stroke={p.color} strokeWidth="12"
              strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-acc} />;
            acc += len;
            return el;
          })}
        </svg>
        <span className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="display text-2xl font-medium text-ink">{center}</span>
          <span className="text-[10px] text-muted">{caption}</span>
        </span>
      </div>
      <ul className="space-y-1.5 text-sm">
        {parts.map((p) => (
          <li key={p.label} className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: p.color }} aria-hidden />
            <span className="text-ink-2">{p.label}</span>
            <span className="tabular-nums text-muted">{p.n} · {pct(p.n, total)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Bars({ rows, unit = "", empty = "Nothing in this range." }: { rows: { label: string; value: number; note?: string }[]; unit?: string; empty?: string }) {
  if (!rows.length) return <Empty text={empty} />;
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ul className="space-y-2.5">
      {rows.map((r, i) => (
        <li key={r.label}>
          <div className="mb-1 flex justify-between gap-2 text-[13px]">
            <span className="truncate text-ink-2">{r.label}</span>
            <span className="shrink-0 tabular-nums text-muted">{fmtInt(r.value)}{unit}{r.note ? ` · ${r.note}` : ""}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-line/60">
            <div className="barin h-2 rounded-full" style={{ width: `${(r.value / max) * 100}%`, animationDelay: `${i * 40}ms`,
              background: i === 0 ? ACCENT : "color-mix(in srgb, var(--ink) 70%, transparent)" }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

const Empty = ({ text = "No data in this range yet." }: { text?: string }) => (
  <p className="py-6 text-center text-sm text-muted">{text}</p>
);

function HourStrip({ byHour }: { byHour: DashboardData["byHour"] }) {
  const counts = Array.from({ length: 24 }, (_, h) => byHour.find((b) => b.hour === h)?.count ?? 0);
  const max = Math.max(...counts, 1);
  return (
    <div>
      <div className="flex h-28 items-end gap-1">
        {counts.map((v, h) => (
          <div key={h} className="flex h-full flex-1 flex-col justify-end" title={`${String(h).padStart(2, "0")}:00 IST · ${v} questions`}>
            <div className="w-full rounded-md transition-all" style={{ height: `${Math.max(4, (v / max) * 100)}%`,
              background: v === max && v > 0 ? ACCENT : "color-mix(in srgb, var(--ink) 18%, transparent)" }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-muted"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>
    </div>
  );
}

function Countdown({ to, now }: { to: string; now: number }) {
  const ms = Math.max(0, Date.parse(to) - now);
  const h = Math.floor(ms / 3600_000), m = Math.floor((ms % 3600_000) / 60_000);
  return <>{h}h {m}m</>;
}

/* ---------- page ---------- */

export default function Dashboard({ initial }: { initial: DashboardData | null }) {
  const router = useRouter();
  const [range, setRange] = useState<Range>(initial?.range ?? "7d");
  const [tab, setTab] = useState<Tab>("Overview");
  const [data, setData] = useState<DashboardData | null>(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => (initial ? Date.parse(initial.generatedAt) : 0));

  const load = useCallback(async (r: Range) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/dashboard?range=${r}`, { cache: "no-store" });
      if (res.status === 401) { router.replace("/login"); return; }
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Could not load the dashboard.");
      setData(body);
      setNow(Date.now());
    } catch (e) {
      setError((e as Error).message || "Could not load the dashboard.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const t = initial ? null : setTimeout(() => load(range), 0);
    const i = setInterval(() => setNow(Date.now()), 15_000);
    return () => { if (t) clearTimeout(t); clearInterval(i); };
  }, [initial, load, range]);

  function changeRange(r: Range) { setRange(r); load(r); }

  return (
    <div className="min-h-dvh px-3 py-3 sm:px-5">
      <div className="mx-auto max-w-7xl">
        <header className="glass z-10 rounded-[1.75rem] px-4 py-3 sm:px-5 lg:sticky lg:top-3">
          <div className="flex flex-wrap items-center gap-3">
            <Link href="/" aria-label="Back to chat" title="Back to chat"
              className="flex h-10 w-10 items-center justify-center rounded-full bg-ink text-app transition hover:-translate-x-0.5">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden><path d="M15 6l-6 6 6 6" /></svg>
            </Link>
            <span className="hidden sm:inline-flex"><Logo className="h-7" label={false} /></span>
            <div className="mr-auto sm:border-l sm:border-line sm:pl-3">
              <h1 className="display text-2xl font-medium text-ink">Dashboard</h1>
              <p className="text-xs text-muted" aria-live="polite">
                {loading ? "Updating…" : data ? `Live from the database · updated ${relTime(data.generatedAt, now || Date.parse(data.generatedAt))}` : ""}
              </p>
            </div>
            <div className="flex w-full items-center gap-2 sm:w-auto">
            <div role="radiogroup" aria-label="Range" className="flex flex-1 justify-between rounded-full bg-panel/60 p-1 ring-1 ring-line/60 sm:flex-none">
              {(Object.keys(RANGE_LABEL) as Range[]).map((r) => (
                <button key={r} type="button" role="radio" aria-checked={range === r} onClick={() => changeRange(r)}
                  className={`rounded-full px-2.5 py-1 text-sm transition sm:px-3 ${range === r ? "bg-ink text-app" : "text-ink-2 hover:text-ink"}`}>
                  {RANGE_LABEL[r]}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => load(range)} disabled={loading} aria-label="Refresh" title="Refresh"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-panel/60 text-ink-2 ring-1 ring-line/60 transition hover:text-ink disabled:opacity-50">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" className={loading ? "spin" : ""} aria-hidden><path d="M21 12a9 9 0 11-3-6.7M21 4v5h-5" /></svg>
            </button>
            <ThemeToggle />
            </div>
          </div>
          <nav className="-mx-1 mt-3 flex gap-1 overflow-x-auto" aria-label="Dashboard sections">
            {TABS.map((t) => (
              <button key={t} type="button" onClick={() => setTab(t)} aria-current={tab === t ? "page" : undefined}
                className={`shrink-0 rounded-full px-4 py-1.5 text-sm transition ${tab === t ? "bg-accent-soft font-medium text-accent-ink" : "text-ink-2 hover:bg-panel/60"}`}>
                {t}
              </button>
            ))}
          </nav>
        </header>

        <main className="mt-3">
          {error && <p role="alert" className="mb-3 rounded-2xl bg-red-50 px-4 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">{error}</p>}
          {!data && !error && <Empty text="Loading…" />}
          {data && (
            <div key={tab + range} className="fade">
              {tab === "Overview" && <Overview d={data} range={range} now={now} />}
              {tab === "Behaviour" && <Behaviour d={data} range={range} />}
              {tab === "Quality" && <Quality d={data} now={now} />}
              {tab === "Agent" && <Agent d={data} />}
              {tab === "Usage & quota" && <Usage d={data} range={range} now={now} />}
              {tab === "Conversations" && <Conversations d={data} now={now} />}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

/* ---------- tabs ---------- */

function TokensChart({ d, range }: { d: DashboardData; range: Range }) {
  const hourly = range === "24h" || d.bucket === "hour";
  const fmtBucket = (b: string) => {
    const t = new Date(b + ":00Z");
    return hourly ? t.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", timeZone: "Asia/Kolkata" })
      : t.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  };
  if (!d.byDay.length) return <Empty />;
  return (
    <div className="h-48">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={d.byDay} margin={{ left: 0, right: 8, top: 6 }}>
          <defs>
            <linearGradient id="tok" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.45} />
              <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <XAxis dataKey="bucket" tickFormatter={fmtBucket} tick={{ fontSize: 11, fill: "var(--muted)" }} axisLine={false} tickLine={false} minTickGap={24} />
          <YAxis tick={{ fontSize: 11, fill: "var(--muted)" }} width={44} axisLine={false} tickLine={false}
            tickFormatter={(v) => new Intl.NumberFormat("en", { notation: "compact" }).format(Number(v))} />
          <Tooltip contentStyle={{ background: "var(--panel)", border: "1px solid var(--line)", borderRadius: 14, color: "var(--ink)" }}
            labelFormatter={(l) => fmtBucket(String(l))}
            formatter={(v, _n, p) => [`${fmtInt(Number(v))} tokens · ${fmtUsd((p.payload as { costUsd: number }).costUsd)}`, "Usage"]} />
          <Area type="linear" dataKey="tokens" stroke="var(--accent)" strokeWidth={2.2} fill="url(#tok)" dot={d.byDay.length <= 12 ? { r: 3, fill: "var(--accent)" } : false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function Overview({ d, range, now }: { d: DashboardData; range: Range; now: number }) {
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
          <div><dt className="text-xs text-muted">Planner fallbacks</dt><dd className="text-xl font-medium tabular-nums">{d.ops.fallbackRate === null ? "–" : `${Math.round(d.ops.fallbackRate * 100)}%`}</dd></div>
          <div><dt className="text-xs text-muted">Background jobs</dt><dd className="text-xl font-medium tabular-nums">{d.ops.worker.pending} <span className="text-sm text-muted">queued</span>{d.ops.worker.failed > 0 && <span className="text-sm text-red-500"> · {d.ops.worker.failed} failed</span>}</dd></div>
        </dl>
        <p className="mt-3 text-[11px] text-muted">Updated {relTime(d.generatedAt, now || Date.parse(d.generatedAt))}</p>
      </Tile>
    </div>
  );
}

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

function Behaviour({ d, range }: { d: DashboardData; range: Range }) {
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
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div><p className="text-xs text-muted">Returning users</p><p className="display mt-1 text-3xl font-medium">{b.users.total ? `${pct(b.users.returning, b.users.total)}%` : "–"}</p><p className="text-xs text-muted">{b.users.returning} of {b.users.total} came back another day</p></div>
          <div><p className="text-xs text-muted">Rate their answers</p><p className="display mt-1 text-3xl font-medium">{b.ratingRate === null ? "–" : `${Math.round(b.ratingRate * 100)}%`}</p><p className="text-xs text-muted">of answers get a rating</p></div>
          <div><p className="text-xs text-muted">Use suggestions</p><p className="display mt-1 text-3xl font-medium">{b.followUps.userMessages ? `${pct(b.followUps.used, b.followUps.userMessages)}%` : "–"}</p><p className="text-xs text-muted">{b.followUps.used} follow-up chips clicked</p></div>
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

function Quality({ d, now }: { d: DashboardData; now: number }) {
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

function Agent({ d }: { d: DashboardData }) {
  return (
    <div className="grid grid-flow-row-dense gap-3 md:grid-cols-2 lg:grid-cols-12">
      <Tile title="Routes the planner chose" hint="count · avg time" className="md:col-span-2 lg:col-span-7">
        <Bars rows={d.routes.map((r) => ({ label: r.route.replace(/_/g, " "), value: r.count, note: fmtMs(r.avgMs) }))} />
      </Tile>
      <Tile title="Guardrails fired" className="lg:col-span-5">
        <Bars rows={d.guardrails.map((g) => ({ label: pretty(g.name), value: g.count }))} empty="None fired in this range." />
      </Tile>
      <Tile title="Latency by stage" hint="average per call" className="md:col-span-2 lg:col-span-7">
        <Bars rows={[...d.byStage].sort((a, b) => b.avgLatencyMs - a.avgLatencyMs).map((s) => ({ label: s.stage, value: Math.round(s.avgLatencyMs), note: `${fmtInt(s.calls)} calls` }))} unit=" ms" />
      </Tile>
      <Tile title="Reliability" className="lg:col-span-5">
        <div className="space-y-4">
          <Ring value={Math.round((d.ops.fallbackRate ?? 0) * 100)} max={d.ops.fallbackRate === null ? null : 100} size={78}
            label="Planner fallbacks" sub="the planner model failed or ran out of quota, so a plain KB answer was given" />
          <Ring value={d.kpis.groundingFailures} max={d.kpis.answers || null} size={78}
            label="Facts rewritten" sub={`${fmtInt(d.kpis.groundingFailures)} of ${fmtInt(d.kpis.answers)} answers failed the first fact check`} />
        </div>
      </Tile>
    </div>
  );
}

function Usage({ d, range, now }: { d: DashboardData; range: Range; now: number }) {
  const b = d.ops.budget;
  const gen = d.ops.quota.filter((q) => q.rpd !== null);
  return (
    <div className="grid grid-flow-row-dense gap-3 md:grid-cols-2 lg:grid-cols-12">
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

const PAGE = 8;
type Filter = "all" | "unhappy" | "negative" | "rated";

function Conversations({ d, now }: { d: DashboardData; now: number }) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(0);
  const t = now || Date.parse(d.generatedAt);
  const list = useMemo(() => d.conversations.filter((c) => {
    if (q && !`${c.title} ${c.username}`.toLowerCase().includes(q.toLowerCase())) return false;
    if (filter === "unhappy") return (c.ratings.unhappy ?? 0) > 0;
    if (filter === "negative") return (c.sentiment.negative ?? 0) > 0;
    if (filter === "rated") return Object.keys(c.ratings).length > 0;
    return true;
  }), [d.conversations, q, filter]);
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const p = Math.min(page, pages - 1);
  const shown = list.slice(p * PAGE, p * PAGE + PAGE);
  const FILTERS: [Filter, string][] = [["all", "All"], ["rated", "Rated"], ["unhappy", "Not happy"], ["negative", "Negative sentiment"]];

  return (
    <Tile>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex min-w-[14rem] flex-1 items-center gap-2 rounded-full bg-panel/60 px-3 ring-1 ring-line/60 focus-within:ring-2 focus-within:ring-accent/40">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-muted" aria-hidden><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
          <label htmlFor="conv-q" className="sr-only">Search conversations</label>
          <input id="conv-q" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} placeholder="Search title or user"
            className="min-w-0 flex-1 bg-transparent py-2 text-sm text-ink outline-none placeholder:text-muted" />
        </div>
        {FILTERS.map(([f, label]) => (
          <button key={f} type="button" onClick={() => { setFilter(f); setPage(0); }} aria-pressed={filter === f}
            className={`rounded-full px-3 py-1.5 text-sm transition ${filter === f ? "bg-ink text-app" : "bg-panel/60 text-ink-2 ring-1 ring-line/60 hover:text-ink"}`}>
            {label}
          </button>
        ))}
      </div>

      {shown.length === 0 ? <Empty text="No conversations match." /> : (
        <ul className="grid gap-2 md:grid-cols-2">
          {shown.map((c) => (
            <li key={c.id}>
              <Link href={`/dashboard/c/${c.id}`}
                className="group flex items-center gap-3 rounded-2xl bg-panel/55 p-3 ring-1 ring-line/50 transition hover:-translate-y-0.5 hover:bg-panel">
                <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-subtle text-sm font-semibold text-ink-2">
                  {c.username.charAt(0).toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-ink">{c.title}</span>
                  <span className="block text-xs text-muted">
                    {c.username} · {c.messages} msgs · {fmtInt(c.tokens)} tok · {fmtUsd(c.costUsd)} · {relTime(c.updatedAt, t)}
                  </span>
                </span>
                <span className="shrink-0 text-right text-xs">
                  <span className="block">{marks(c.ratings, { happy: "😊", neutral: "😐", unhappy: "🙁" })}</span>
                  <span className="block text-muted">{marks(c.sentiment, { positive: "▲", neutral: "■", negative: "▼" })}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 flex items-center justify-between text-sm text-muted">
        <span>{list.length} conversations{d.conversations.length >= 300 ? " (latest 300)" : ""}</span>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setPage(p - 1)} disabled={p === 0} aria-label="Previous page"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-panel/60 ring-1 ring-line/60 disabled:opacity-40">‹</button>
          <span className="tabular-nums">{p + 1} / {pages}</span>
          <button type="button" onClick={() => setPage(p + 1)} disabled={p >= pages - 1} aria-label="Next page"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-panel/60 ring-1 ring-line/60 disabled:opacity-40">›</button>
        </div>
      </div>
    </Tile>
  );
}

function marks(map: Record<string, number>, icons: Record<string, string>) {
  const parts = Object.entries(icons).filter(([k]) => map[k]).map(([k, icon]) => `${icon}${map[k]}`);
  return parts.length ? parts.join(" ") : "–";
}
