import Link from "next/link";
import { useMemo, useState } from "react";
import type { DashboardData } from "@/server/dashboard/queries";
import { fmtInt, fmtUsd, relTime } from "@/lib/format";
import { Tile, Empty } from "../parts";

const PAGE = 8;
type Filter = "all" | "unhappy" | "negative" | "rated";

export default function Conversations({ d, now }: { d: DashboardData; now: number }) {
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
