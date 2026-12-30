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
