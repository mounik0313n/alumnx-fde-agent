import type { JobCard as Job } from "@/server/types";

function scoreClass(score: number) {
  if (score >= 70) return "bg-emerald-100 text-emerald-800 ring-emerald-300";
  if (score >= 45) return "bg-amber-100 text-amber-900 ring-amber-300";
  return "bg-gray-100 text-gray-700 ring-gray-300";
}

export default function JobCard({ job }: { job: Job }) {
  return (
    <article className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold leading-snug text-gray-900">{job.title}</h3>
          <p className="text-sm text-gray-600">{job.company}</p>
          <p className="mt-0.5 text-xs text-gray-500">
            {[job.location, job.experience].filter(Boolean).join(" · ")}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span className={`rounded-full px-2 py-0.5 text-sm font-bold ring-1 ${scoreClass(job.score)}`}
            title="Match score out of 100">
            {Math.round(job.score)}
          </span>
          {job.stretch && (
            <span className="rounded-full bg-purple-100 px-2 py-0.5 text-[11px] font-medium text-purple-800">stretch</span>
          )}
        </div>
      </div>
      {job.why && <p className="mt-2 text-sm text-gray-700">{job.why}</p>}
      {(job.matchedSkills.length > 0 || job.missingSkills.length > 0) && (
        <div className="mt-2 flex flex-wrap gap-1">
          {job.matchedSkills.map((s) => (
            <span key={"m" + s} className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-800 ring-1 ring-emerald-200">
              ✓ {s}
            </span>
          ))}
          {job.missingSkills.map((s) => (
            <span key={"x" + s} className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-900 ring-1 ring-amber-200">
              + {s}
            </span>
          ))}
        </div>
      )}
      <a href={job.url} target="_blank" rel="noopener noreferrer"
        className="mt-3 inline-flex items-center gap-1 rounded-full bg-wa-teal px-3 py-1 text-sm font-medium text-white hover:bg-wa-dark">
        View on Alumnx <span aria-hidden>↗</span>
      </a>
    </article>
  );
}
