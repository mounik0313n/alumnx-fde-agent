"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function LoginForm() {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      if (res.ok) {
        router.replace("/");
        router.refresh();
        return;
      }
      const body = await res.json().catch(() => ({}));
      setError(body.error ?? (res.status === 401 ? "Wrong username or password." : "Sign-in failed. Try again."));
    } catch {
      setError("Network error. Check your connection and try again.");
    }
    setBusy(false);
  }

  return (
    <div className="w-full max-w-sm overflow-hidden rounded-2xl bg-white shadow-lg">
      <div className="bg-wa-dark px-6 py-5 text-white">
        <div className="flex items-center gap-3">
          <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-full bg-wa-green text-lg font-bold text-wa-dark">A</span>
          <div>
            <h1 className="text-lg font-semibold">Alumnx Assistant</h1>
            <p className="text-sm text-white/80">Programs, admissions and jobs, answered.</p>
          </div>
        </div>
      </div>
      <form onSubmit={submit} className="space-y-4 px-6 py-6">
        <div>
          <label htmlFor="u" className="mb-1 block text-sm font-medium text-gray-700">Username</label>
          <input id="u" autoComplete="username" required value={username} onChange={(e) => setUsername(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-base outline-none focus:border-wa-teal focus:ring-2 focus:ring-wa-teal/30" />
        </div>
        <div>
          <label htmlFor="p" className="mb-1 block text-sm font-medium text-gray-700">Password</label>
          <input id="p" type="password" autoComplete="current-password" required value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-base outline-none focus:border-wa-teal focus:ring-2 focus:ring-wa-teal/30" />
        </div>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <button type="submit" disabled={busy}
          className="w-full rounded-full bg-wa-teal px-4 py-2.5 font-semibold text-white transition hover:bg-wa-dark disabled:opacity-60">
          {busy ? "Signing in…" : "Sign in"}
        </button>
        <p className="text-center text-xs text-gray-500">Demo access for judges</p>
      </form>
    </div>
  );
}
