// Runs once when a server instance starts (Next.js instrumentation). Validates configuration with Zod.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { checkEnv } = await import("@/server/infra/env");
  const { problems, warnings } = checkEnv();
  for (const w of warnings) console.warn(`[config] ${w}`);
  if (problems.length) {
    const msg = `[config] invalid environment: ${problems.join("; ")}. See .env.example.`;
    console.error(msg);
    if (process.env.NODE_ENV === "production") throw new Error(msg);
  }
}

// Errors Next.js catches in routes and server components: one structured log line each (Vercel keeps the logs).
export async function onRequestError(err: unknown, request: { path: string; method: string }, context: { routePath?: string; routeType?: string }) {
  const e = err as { message?: string; digest?: string };
  console.error(JSON.stringify({
    msg: "request error", path: request.path, method: request.method, route: context.routePath, type: context.routeType,
    digest: e?.digest, error: String(e?.message ?? err).slice(0, 500),
  }));
}
