import type { JobCard as Job } from "@/server/types";

function scoreTone(score: number) {
  if (score >= 70) return { ring: "#10b981", text: "text-emerald-700 dark:text-emerald-300" };
  if (score >= 45) return { ring: "#f59e0b", text: "text-amber-700 dark:text-amber-300" };
  return { ring: "#94a3b8", text: "text-muted" };
}

/** Circular score gauge: the arc length is the match score out of 100. */
function Gauge({ score }: { score: number }) {
  const s = Math.max(0, Math.min(100, Math.round(score)));
  const tone = scoreTone(s);
  const r = 17, c = 2 * Math.PI * r;
  return (
    <div className="relative h-11 w-11 shrink-0" title={`Match score ${s} out of 100`} aria-label={`Match score ${s} out of 100`}>
      <svg viewBox="0 0 40 40" className="h-11 w-11 -rotate-90" aria-hidden>
        <circle cx="20" cy="20" r={r} fill="none" stroke="var(--line)" strokeWidth="4" />
        <circle cx="20" cy="20" r={r} fill="none" stroke={tone.ring} strokeWidth="4" strokeLinecap="round"
          strokeDasharray={`${(s / 100) * c} ${c}`} />
      </svg>
      <span className={`absolute inset-0 flex items-center justify-center text-sm font-bold tabular-nums ${tone.text}`}>{s}</span>
    </div>
  );
}

export default function JobCard({ job, rank }: { job: Job; rank?: number }) {
  return (
    <article className="rise flex flex-col rounded-2xl border border-line bg-panel p-3 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold leading-snug text-ink">
            {rank !== undefined && <span className="mr-1 text-muted">#{rank}</span>}{job.title}
          </h3>
          <p className="text-sm text-ink-2">{job.company}</p>
          <p className="mt-0.5 text-xs text-muted">{[job.location, job.experience].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Gauge score={job.score} />
          {job.stretch && (
            <span className="rounded-full bg-purple-100 px-2 py-0.5 text-[11px] font-medium text-purple-800 dark:bg-purple-900/40 dark:text-purple-200">
              stretch
            </span>
          )}
        </div>
      </div>
      {job.why && <p className="mt-2 text-sm leading-relaxed text-ink-2">{job.why}</p>}
      {(job.matchedSkills.length > 0 || job.missingSkills.length > 0) && (
        <div className="mt-2 flex flex-wrap gap-1">
          {job.matchedSkills.map((s) => (
            <span key={"m" + s} className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-200 dark:ring-emerald-800">
              ✓ {s}
            </span>
          ))}
          {job.missingSkills.map((s) => (
            <span key={"x" + s} className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-900 ring-1 ring-amber-200 dark:bg-amber-900/30 dark:text-amber-200 dark:ring-amber-800"
              title="Skill the job asks for that the resume does not show">
              + {s}
            </span>
          ))}
        </div>
      )}
      <a href={job.url} target="_blank" rel="noopener noreferrer"
        className="mt-3 inline-flex w-fit items-center gap-1 rounded-full bg-wa-teal px-3 py-1 text-sm font-medium text-white hover:bg-wa-dark">
        View on Alumnx <span aria-hidden>↗</span>
      </a>
    </article>
  );
}
