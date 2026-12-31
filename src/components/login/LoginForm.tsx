"use client";

import { useState } from "react";
import Logo from "@/components/ui/Logo";

type Role = "candidate" | "admin";

const OPTIONS: { role: Role; title: string; lines: string[] }[] = [
  { role: "candidate", title: "Candidate", lines: ["Ask about programs, fees, cohorts", "Upload a resume, get ranked jobs"] },
  { role: "admin", title: "Admin", lines: ["Dashboard and behaviour analysis", "Tokens and cost for every chat"] },
];

/** Two sample sign-ins, no username or password. Candidate gets a private guest account per browser, remembered for 30 days. */
export default function LoginForm() {
  const [busy, setBusy] = useState<Role | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function signIn(role: Role) {
    setBusy(role);
    setError(null);
    try {
      const res = await fetch("/api/login/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role }),
      });
      if (res.ok) {
        // Full navigation, so the server renders the next page with the new session cookie.
        window.location.assign(role === "admin" ? "/dashboard" : "/");
        return;
      }
      const body = await res.json().catch(() => ({}));
      setError(body.error ?? "Sign-in failed. Try again.");
    } catch {
      setError("Network error. Check your connection and try again.");
    }
    setBusy(null);
  }

  return (
    <div className="glass rise w-full rounded-[2rem] p-6 sm:p-8">
      <div className="flex items-center justify-between">
        <Logo className="h-8" />
      </div>
      <h1 className="display mt-8 text-[clamp(2rem,6vw,2.6rem)] font-medium text-ink sm:mt-10">Sign in</h1>
      <p className="mt-2 text-sm text-muted">Sample access for the demo. Pick a role, no password needed.</p>

      <div className="mt-6 grid gap-3">
        {OPTIONS.map((o) => (
          <button key={o.role} type="button" onClick={() => signIn(o.role)} disabled={busy !== null}
            className={`group flex items-center justify-between gap-4 rounded-[1.5rem] p-4 text-left transition hover:-translate-y-0.5 disabled:opacity-60 sm:p-5 ${
              o.role === "admin" ? "bg-ink text-app" : "bg-panel/80 text-ink ring-1 ring-line/70"}`}>
            <span className="min-w-0">
              <span className="block text-xl font-medium">{o.title}</span>
              {o.lines.map((l) => (
                <span key={l} className={`block text-[13px] ${o.role === "admin" ? "text-app/60" : "text-muted"}`}>{l}</span>
              ))}
            </span>
            <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition group-hover:translate-x-0.5 ${
              o.role === "admin" ? "bg-app/15" : "bg-ink text-app"}`}>
              {busy === o.role
                ? <span className="spin inline-block h-4 w-4 rounded-full border-2 border-current border-t-transparent" />
                : <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden><path d="M9 6l6 6-6 6" /></svg>}
            </span>
          </button>
        ))}
      </div>
      {error && <p role="alert" className="fade mt-3 rounded-2xl bg-red-50 px-4 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">{error}</p>}
      <p className="mt-5 text-[11px] leading-snug text-muted">
        Answers are AI-generated from the Alumnx Knowledge Base and can be wrong. Please don&apos;t share passwords or ID numbers in chat.
      </p>
    </div>
  );
}
