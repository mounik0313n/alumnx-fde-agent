"use client";

// Shared building blocks for the admin dashboard: tiles, gauges, charts.
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { DashboardData, Range } from "@/server/dashboard/queries";
import { fmtInt, fmtUsd } from "@/lib/format";

export const RANGE_LABEL: Record<Range, string> = { "24h": "24h", "7d": "7 days", "30d": "30 days", all: "All" };
export const ACCENT = "var(--accent)";
export const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
export const pretty = (s: string) => s.replace(/_/g, " ");

export function Tile({ title, hint, children, className = "", dark = false }: {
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

export function Big({ value, sub, dark = false }: { value: string; sub?: string; dark?: boolean }) {
  return (
    <div>
      <p className="display text-4xl font-medium tabular-nums">{value}</p>
      {sub && <p className={`mt-1 text-sm ${dark ? "text-app/55" : "text-muted"}`}>{sub}</p>}
    </div>
  );
}

/** Ring gauge: value out of max. Turns red past 90 %. */
export function Ring({ value, max, size = 92, label, sub }: { value: number; max: number | null; size?: number; label: string; sub?: string }) {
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
export function Donut({ parts, center, caption }: { parts: { label: string; n: number; color: string }[]; center: string; caption: string }) {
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

export function Bars({ rows, unit = "", empty = "Nothing in this range." }: { rows: { label: string; value: number; note?: string }[]; unit?: string; empty?: string }) {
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

export const Empty = ({ text = "No data in this range yet." }: { text?: string }) => (
  <p className="py-6 text-center text-sm text-muted">{text}</p>
);

export function HourStrip({ byHour }: { byHour: DashboardData["byHour"] }) {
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

export function Countdown({ to, now }: { to: string; now: number }) {
  const ms = Math.max(0, Date.parse(to) - now);
  const h = Math.floor(ms / 3600_000), m = Math.floor((ms % 3600_000) / 60_000);
  return <>{h}h {m}m</>;
}

export function TokensChart({ d, range }: { d: DashboardData; range: Range }) {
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
