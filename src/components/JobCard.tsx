import type { JobCard as Job } from "@/server/types";

function scoreTone(score: number) {
  if (score >= 70) return { ring: "var(--accent)", text: "text-ink" };
  if (score >= 45) return { ring: "color-mix(in srgb, var(--accent) 55%, var(--line))", text: "text-ink-2" };
  return { ring: "var(--muted)", text: "text-muted" };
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
          strokeDasharray={`${(s / 100) * c} ${c}`} className="grow" style={{ ["--len" as string]: `${(s / 100) * c}`, strokeDashoffset: 0 }} />
      </svg>
      <span className={`absolute inset-0 flex items-center justify-center text-sm font-bold tabular-nums ${tone.text}`}>{s}</span>
    </div>
  );
}

export default function JobCard({ job, rank }: { job: Job; rank?: number }) {
  return (
    <article className="rise flex flex-col rounded-[1.5rem] bg-panel/85 p-4 ring-1 ring-line/60 backdrop-blur transition hover:-translate-y-0.5 hover:shadow-[0_18px_40px_-22px_rgba(60,40,20,.45)]">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold leading-snug text-ink">
            {rank !== undefined && <span className="mr-1.5 text-muted">{String(rank).padStart(2, "0")}</span>}{job.title}
          </h3>
          <p className="text-sm text-ink-2">{job.company}</p>
          <p className="mt-0.5 text-xs text-muted">{[job.location, job.experience].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Gauge score={job.score} />
          {job.stretch && (
            <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent-ink">
              stretch
            </span>
          )}
        </div>
      </div>
      {job.why && <p className="mt-2 text-sm leading-relaxed text-ink-2">{job.why}</p>}
      {(job.matchedSkills.length > 0 || job.missingSkills.length > 0) && (
        <div className="mt-2 flex flex-wrap gap-1">
          {job.matchedSkills.map((s) => (
            <span key={"m" + s} className="rounded-full bg-subtle px-2.5 py-0.5 text-xs text-ink-2">
              ✓ {s}
            </span>
          ))}
          {job.missingSkills.map((s) => (
            <span key={"x" + s} className="rounded-full px-2.5 py-0.5 text-xs text-accent-ink ring-1 ring-accent/40"
              title="Skill the job asks for that the resume does not show">
              + {s}
            </span>
          ))}
        </div>
      )}
      <a href={job.url} target="_blank" rel="noopener noreferrer"
        className="pill-go mt-3 w-fit text-sm">
        <span>View on Alumnx</span>
        <span className="knob !h-7 !w-7"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden><path d="M7 17L17 7M8 7h9v9" /></svg></span>
      </a>
    </article>
  );
}
