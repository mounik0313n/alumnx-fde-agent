import { redirect } from "next/navigation";
import { getSession } from "@/server/auth/session";
import LoginForm from "@/components/login/LoginForm";
import ThemeToggle from "@/components/ui/ThemeToggle";

export default async function LoginPage() {
  if (await getSession()) redirect("/");
  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden px-4 py-10">
      <div aria-hidden className="orb-soft float pointer-events-none absolute -right-24 top-10 h-96 w-96 rounded-full" />
      <div className="absolute right-4 top-4"><ThemeToggle /></div>
      <div className="grid w-full max-w-5xl gap-4 lg:grid-cols-[1fr_1fr]">
        <div className="flex flex-col gap-4">
          <LoginForm />
          <section className="rise flex flex-wrap items-end justify-between gap-2 rounded-[2rem] bg-ink p-6 text-app sm:p-7" style={{ animationDelay: ".08s" }}>
            <div>
              <p className="display text-3xl">New in</p>
              <p className="mt-1 text-xl text-app/55">Resume to jobs</p>
            </div>
            <p className="text-sm text-app/80">Drop a PDF or Word resume, get ranked roles</p>
          </section>
        </div>
        <section className="rise relative hidden min-h-[30rem] overflow-hidden rounded-[2rem] bg-panel p-3 lg:flex" style={{ animationDelay: ".14s" }}>
          <div className="relative flex w-[55%] min-w-0 flex-col justify-between overflow-hidden rounded-[1.6rem] bg-subtle p-6">
            <div aria-hidden className="orb-soft absolute -left-10 top-1/3 h-64 w-64 rounded-full" />
            <div className="relative">
              <p className="display text-[clamp(2.5rem,4.4vw,3.75rem)] font-medium text-ink">Ask</p>
              <p className="display text-[clamp(2.5rem,4.4vw,3.75rem)] font-medium text-muted/70">anything</p>
            </div>
            <ul className="relative space-y-1 text-[15px] text-ink-2">
              <li>Programs &amp; fees</li><li>Cohorts &amp; dates</li><li>Admissions</li>
            </ul>
            <p className="relative text-center text-sm text-ink-2">✳ Alumnx AI Labs</p>
          </div>
          <div className="relative flex flex-1 flex-col items-end justify-between p-5 text-right">
            <p className="text-[15px] leading-snug text-ink-2">Grounded answers<br />Fact-checked against the KB</p>
            <div aria-hidden className="orb float absolute -right-16 top-1/2 h-56 w-56 -translate-y-1/2 rounded-full" />
            <p className="relative text-sm text-muted">Built for the AI FDE Talent Hunt</p>
          </div>
        </section>
      </div>
    </main>
  );
}
