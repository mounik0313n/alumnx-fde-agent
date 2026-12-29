import { z } from "zod";

// Every variable the server reads, with the same defaults the code uses. Checked once at start-up
// (src/instrumentation.ts) so a missing secret fails loudly instead of as a 500 on the first chat.
const optionalNumber = z.coerce.number().positive().optional();
export const envSchema = z.object({
  GEMINI_API_KEY: z.string().min(10, "missing"),
  ALUMNX_MCP_URL: z.url("must be the MCP link"),
  DATABASE_URL: z.string().startsWith("postgres", "must be a Postgres connection string"),
  SESSION_SECRET: z.string().min(16, "too short"),
  DEMO_USERNAME: z.string().optional(),
  DEMO_ADMIN_BUTTON: z.enum(["true", "false"]).optional(),
  DAILY_BUDGET_USD: optionalNumber,
  GLOBAL_DAILY_BUDGET_USD: optionalNumber,
  GEMINI_RPD: optionalNumber,
  GEMINI_RPM: optionalNumber,
  KB_MODE: z.enum(["whole", "hybrid"]).optional(),
  JOBS_ENABLED: z.enum(["true", "false"]).optional(),
  // Upstash: optional. Missing = Postgres limits/cache and in-process background work.
  UPSTASH_REDIS_REST_URL: z.url().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().min(10).optional(),
  QSTASH_TOKEN: z.string().min(10).optional(),
  QSTASH_CURRENT_SIGNING_KEY: z.string().min(10).optional(),
  QSTASH_NEXT_SIGNING_KEY: z.string().min(10).optional(),
  WORKER_BASE_URL: z.url().optional(),
  KV_REST_API_URL: z.url().optional(),
  KV_REST_API_TOKEN: z.string().min(10).optional(),
  QSTASH_URL: z.url().optional(),
});

const REQUIRED = ["GEMINI_API_KEY", "ALUMNX_MCP_URL", "DATABASE_URL", "SESSION_SECRET"];

/** Returns problems as "NAME: reason", never the values. */
export function checkEnv(env: NodeJS.ProcessEnv = process.env): { problems: string[]; warnings: string[] } {
  const clean = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== "")); // empty means unset
  const r = envSchema.safeParse(clean);
  const issues = r.success ? [] : r.error.issues.map((i) => ({ name: String(i.path[0]), text: `${i.path.join(".")}: ${i.message}` }));
  // Only the four secrets stop the server; a bad optional value falls back to its default, with a warning.
  const problems = issues.filter((i) => REQUIRED.includes(i.name)).map((i) => i.text);
  const warnings = issues.filter((i) => !REQUIRED.includes(i.name)).map((i) => `${i.text} (using the default)`);
  const rUrl = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL, rTok = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN;
  if (!!rUrl !== !!rTok) warnings.push("UPSTASH_REDIS_REST_URL and _TOKEN: set both or neither (Redis is off)");
  if (env.QSTASH_TOKEN && !(env.QSTASH_CURRENT_SIGNING_KEY && env.QSTASH_NEXT_SIGNING_KEY)) warnings.push("QSTASH signing keys missing: the worker will refuse every delivery");
  if ((env.SESSION_SECRET ?? "").length > 0 && (env.SESSION_SECRET ?? "").length < 32) warnings.push("SESSION_SECRET: use 32+ random characters");
  return { problems, warnings };
}
