"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { DashboardData, Range } from "@/server/dashboard/queries";
import { relTime } from "@/lib/format";
import ThemeToggle from "@/components/ui/ThemeToggle";
import Logo from "@/components/ui/Logo";
import { RANGE_LABEL, Empty } from "./parts";
import Overview from "./tabs/Overview";
import Behaviour from "./tabs/Behaviour";
import Quality from "./tabs/Quality";
import Agent from "./tabs/Agent";
import Usage from "./tabs/Usage";
import Conversations from "./tabs/Conversations";

const TABS = ["Overview", "Behaviour", "Quality", "Agent", "Usage & quota", "Conversations"] as const;
type Tab = (typeof TABS)[number];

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
