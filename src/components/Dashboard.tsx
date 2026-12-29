"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { DashboardData, Range } from "@/server/dashboard";
import { fmtInt, fmtMs, fmtUsd, relTime } from "./format";
import ThemeToggle from "./ThemeToggle";

const RANGE_LABEL: Record<Range, string> = { "24h": "24 hours", "7d": "7 days", "30d": "30 days", all: "All time" };
const TEAL = "#128c7e";
const AXIS = { fontSize: 11, fill: "var(--muted)" };

function Card({ title, children, className = "" }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-xl bg-panel p-4 shadow-sm ${className}`}>
      <h2 className="mb-3 text-sm font-semibold text-ink-2">{title}</h2>
      {children}
    </section>
  );
}

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl bg-panel p-4 shadow-sm">
      <p className="text-xs font-medium text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums text-ink">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
    </div>
  );
}

function Split({ rows, total }: { rows: { label: string; emoji: string; n: number; color: string }[]; total: number }) {
  return (
    <ul className="space-y-2">
      {rows.map((r) => {
        const pct = total ? (r.n / total) * 100 : 0;
        return (
          <li key={r.label}>
            <div className="flex justify-between text-sm">
              <span><span aria-hidden>{r.emoji}</span> {r.label}</span>
              <span className="tabular-nums text-ink-2">{r.n} <span className="text-muted">({pct.toFixed(0)}%)</span></span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-subtle">
              <div className="h-2 rounded-full" style={{ width: `${pct}%`, background: r.color }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const Empty = ({ text = "No data in this range yet." }: { text?: string }) => (
  <p className="py-6 text-center text-sm text-muted">{text}</p>
);

export default function Dashboard({ initial }: { initial: DashboardData | null }) {
  const router = useRouter();
  const [range, setRange] = useState<Range>(initial?.range ?? "7d");
  const [data, setData] = useState<DashboardData | null>(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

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

  function changeRange(r: Range) {
    setRange(r);
    load(r);
  }

  const k = data?.kpis;
  const hasData = !!k && (k.messages > 0 || data.byStage.length > 0);
  const fmtBucket = (b: string) =>
    range === "24h" ? b.slice(11, 16) : new Date(b + ":00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short" });

  return (
    <div className="min-h-dvh bg-app">
      <header className="bg-head text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3">
          <Link href="/" className="rounded-full px-2 py-1 text-sm hover:bg-white/10">← Chat</Link>
          <h1 className="flex-1 font-semibold">Alumnx Assistant · Admin dashboard</h1>
          <ThemeToggle />
          <div className="flex items-center gap-2 text-sm">
            <label htmlFor="range" className="sr-only">Range</label>
            <select id="range" value={range} onChange={(e) => changeRange(e.target.value as Range)}
              className="rounded-md bg-white/15 px-2 py-1 text-white outline-none [&>option]:text-ink">
              {(Object.keys(RANGE_LABEL) as Range[]).map((r) => <option key={r} value={r}>{RANGE_LABEL[r]}</option>)}
            </select>
            <span className="text-xs text-white/80" aria-live="polite">
              {loading ? "Updating…" : data ? `Updated ${relTime(data.generatedAt, now)}` : ""}
            </span>
            <button type="button" onClick={() => load(range)} disabled={loading}
              className="rounded-full bg-white/15 px-3 py-1 hover:bg-white/25 disabled:opacity-60">Refresh</button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-4 px-4 py-4">
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {!data && !error && <Empty text="Loading…" />}
        {data && !hasData && (
          <div className="rounded-xl bg-panel p-8 text-center shadow-sm">
            <p className="text-lg font-semibold text-ink">No activity in this range yet</p>
            <p className="mt-1 text-sm text-muted">Ask the assistant a few questions, then press Refresh. Everything here is read live from the database.</p>
            <Link href="/" className="mt-4 inline-block rounded-full bg-wa-teal px-4 py-2 text-sm font-semibold text-white hover:bg-wa-dark">Open the chat</Link>
          </div>
        )}

        {data && k && hasData && (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
              <Kpi label="Conversations" value={fmtInt(k.conversations)} />
              <Kpi label="Messages" value={fmtInt(k.messages)} hint={`${fmtInt(k.answers)} answers`} />
              <Kpi label="Total cost" value={fmtUsd(k.totalCostUsd)} />
              <Kpi label="Avg cost per answer" value={fmtUsd(k.avgCostPerAnswerUsd)} />
              <Kpi label="Time to first word p50" value={fmtMs(k.p50TtfwMs)} />
              <Kpi label="Time to first word p95" value={fmtMs(k.p95TtfwMs)} />
              <Kpi label="Grounding failures" value={fmtInt(k.groundingFailures)} hint="answers rewritten after the check" />
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="Human provided · ratings from users">
                {data.human.total === 0 ? <Empty text="No ratings yet." /> : (
                  <Split total={data.human.total} rows={[
                    { label: "Happy", emoji: "😊", n: data.human.happy, color: "#1f9d55" },
                    { label: "Neutral", emoji: "😐", n: data.human.neutral, color: "#8a96a0" },
                    { label: "Not happy", emoji: "🙁", n: data.human.unhappy, color: "#d64545" },
                  ]} />
                )}
                <p className="mt-3 text-xs text-muted">{data.human.total} ratings on assistant replies.</p>
              </Card>
              <Card title="AI evaluated · sentiment of user messages">
                {data.ai.total === 0 ? <Empty text="No sentiment scored yet." /> : (
                  <Split total={data.ai.total} rows={[
                    { label: "Positive", emoji: "▲", n: data.ai.positive, color: "#1f9d55" },
                    { label: "Neutral", emoji: "■", n: data.ai.neutral, color: "#8a96a0" },
                    { label: "Negative", emoji: "▼", n: data.ai.negative, color: "#d64545" },
                  ]} />
                )}
                <p className="mt-3 text-xs text-muted">
                  {data.ai.total} messages scored
                  {data.ai.avgConfidence !== null && ` · avg confidence ${(data.ai.avgConfidence * 100).toFixed(0)}%`}
                </p>
              </Card>
            </div>
            <p className="rounded-lg bg-panel px-4 py-2 text-sm text-ink-2 shadow-sm">
              <span className="font-semibold">Human vs AI agreement: </span>
              {data.agreement.rate === null ? "not enough overlap yet (needs a rated reply whose question was also scored)."
                : `${(data.agreement.rate * 100).toFixed(0)}% (${data.agreement.agree} of ${data.agreement.pairs} pairs agree; happy↔positive, neutral↔neutral, not happy↔negative).`}
            </p>

            <div className="grid gap-4 lg:grid-cols-3">
              <Card title="Agent routes · tools the planner chose">
                {data.routes.length === 0 ? <Empty /> : (
                  <ul className="space-y-1.5 text-sm">
                    {data.routes.map((r) => (
                      <li key={r.route} className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-xs text-ink-2">{r.route}</span>
                        <span className="shrink-0 tabular-nums text-muted">{fmtInt(r.count)} · {fmtMs(r.avgMs)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              <Card title="Guardrails fired">
                {data.guardrails.length === 0 ? <Empty text="None fired in this range." /> : (
                  <ul className="space-y-1.5 text-sm">
                    {data.guardrails.map((g) => (
                      <li key={g.name} className="flex justify-between gap-2">
                        <span className="text-ink-2">{g.name.replace(/_/g, " ")}</span>
                        <span className="tabular-nums text-muted">{fmtInt(g.count)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              <Card title="Reported answers">
                {data.reports.length === 0 ? <Empty text="No reports in this range." /> : (
                  <ul className="space-y-1.5 text-sm">
                    {data.reports.map((r) => (
                      <li key={r.messageId} className="flex justify-between gap-2">
                        <span className="truncate text-ink-2">⚑ {r.reason}</span>
                        <span className="shrink-0 text-xs text-muted">{relTime(r.createdAt, Date.parse(data.generatedAt))}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="Question types">
                {data.categories.length === 0 ? <Empty /> : (
                  <div style={{ height: Math.max(160, data.categories.length * 34) }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.categories} layout="vertical" margin={{ left: 8, right: 24 }}>
                        <CartesianGrid horizontal={false} stroke="var(--line)" />
                        <XAxis type="number" allowDecimals={false} tick={AXIS} />
                        <YAxis type="category" dataKey="category" width={120} tick={AXIS} />
                        <Tooltip cursor={{ fill: "var(--subtle)" }} formatter={(v) => [v, "Answers"]} />
                        <Bar dataKey="count" fill={TEAL} radius={[0, 4, 4, 0]} barSize={18} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </Card>
              <Card title={`Tokens per ${range === "24h" ? "hour" : "day"}`}>
                {data.byDay.length === 0 ? <Empty /> : (
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={data.byDay} margin={{ left: 0, right: 16, top: 8 }}>
                        <CartesianGrid vertical={false} stroke="var(--line)" />
                        <XAxis dataKey="bucket" tickFormatter={fmtBucket} tick={AXIS} />
                        <YAxis tick={AXIS} width={56} tickFormatter={(v) => fmtInt(Number(v))} />
                        <Tooltip labelFormatter={(l) => fmtBucket(String(l))}
                          formatter={(v, _n, p) => [`${fmtInt(Number(v))} tokens · ${fmtUsd((p.payload as { costUsd: number }).costUsd)}`, "Usage"]} />
                        <Line type="monotone" dataKey="tokens" stroke={TEAL} strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </Card>
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
              <Card title="Cost by stage" className="lg:col-span-2">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs text-muted">
                      <tr><th className="py-1 pr-3 font-medium">Stage</th><th className="pr-3 text-right font-medium">Calls</th>
                        <th className="pr-3 text-right font-medium">Tokens in</th><th className="pr-3 text-right font-medium">Out</th>
                        <th className="pr-3 text-right font-medium">Thinking</th><th className="pr-3 text-right font-medium">Cost</th>
                        <th className="text-right font-medium">Avg latency</th></tr>
                    </thead>
                    <tbody className="tabular-nums">
                      {data.byStage.map((s) => (
                        <tr key={s.stage} className="border-t border-line">
                          <td className="py-1.5 pr-3 font-medium">{s.stage}</td>
                          <td className="pr-3 text-right">{fmtInt(s.calls)}</td>
                          <td className="pr-3 text-right">{fmtInt(s.inputTokens)}</td>
                          <td className="pr-3 text-right">{fmtInt(s.outputTokens)}</td>
                          <td className="pr-3 text-right">{fmtInt(s.thinkingTokens)}</td>
                          <td className="pr-3 text-right">{fmtUsd(s.costUsd)}</td>
                          <td className="text-right">{fmtMs(s.avgLatencyMs)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {data.byStage.length === 0 && <Empty />}
                </div>
              </Card>
              <Card title="Cost by model">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted">
                    <tr><th className="py-1 pr-3 font-medium">Model</th><th className="pr-3 text-right font-medium">Calls</th>
                      <th className="pr-3 text-right font-medium">Tokens</th><th className="text-right font-medium">Cost</th></tr>
                  </thead>
                  <tbody className="tabular-nums">
                    {data.byModel.map((m) => (
                      <tr key={m.model} className="border-t border-line">
                        <td className="break-all py-1.5 pr-3">{m.model}</td>
                        <td className="pr-3 text-right">{fmtInt(m.calls)}</td>
                        <td className="pr-3 text-right">{fmtInt(m.tokens)}</td>
                        <td className="text-right">{fmtUsd(m.costUsd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {data.byModel.length === 0 && <Empty />}
              </Card>
            </div>

            <Card title="Conversations">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-sm">
                  <thead className="text-left text-xs text-muted">
                    <tr><th className="py-1 pr-3 font-medium">Title</th><th className="pr-3 font-medium">User</th>
                      <th className="pr-3 text-right font-medium">Messages</th><th className="pr-3 text-right font-medium">Tokens</th>
                      <th className="pr-3 text-right font-medium">Cost</th><th className="pr-3 font-medium">Last activity</th>
                      <th className="pr-3 font-medium">Human ratings</th><th className="font-medium">AI sentiment</th></tr>
                  </thead>
                  <tbody className="tabular-nums">
                    {data.conversations.map((c) => (
                      <tr key={c.id} className="border-t border-line hover:bg-subtle">
                        <td className="max-w-[260px] py-1.5 pr-3">
                          <Link href={`/dashboard/c/${c.id}`} className="block truncate font-medium text-[#027eb5] hover:underline">{c.title}</Link>
                        </td>
                        <td className="pr-3">{c.username}</td>
                        <td className="pr-3 text-right">{c.messages}</td>
                        <td className="pr-3 text-right">{fmtInt(c.tokens)}</td>
                        <td className="pr-3 text-right">{fmtUsd(c.costUsd)}</td>
                        <td className="pr-3 text-muted">{relTime(c.updatedAt, now)}</td>
                        <td className="pr-3">{counts(c.ratings, { happy: "😊", neutral: "😐", unhappy: "🙁" })}</td>
                        <td>{counts(c.sentiment, { positive: "▲", neutral: "■", negative: "▼" })}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {data.conversations.length === 0 && <Empty />}
              </div>
            </Card>
          </>
        )}
      </main>
    </div>
  );
}

function counts(map: Record<string, number>, icons: Record<string, string>) {
  const parts = Object.entries(icons).filter(([k]) => map[k]).map(([k, icon]) => `${icon} ${map[k]}`);
  return parts.length ? <span title={Object.entries(map).map(([k, v]) => `${k}: ${v}`).join(", ")}>{parts.join("  ")}</span>
    : <span className="text-muted">–</span>;
}
