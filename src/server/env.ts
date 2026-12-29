import { z } from "zod";

const schema = z.object({
  GEMINI_API_KEY: z.string().min(10),
  ALUMNX_MCP_URL: z.string().url(),
  DATABASE_URL: z.string().min(10),
  SESSION_SECRET: z.string().min(32),
  GEMINI_CHAT_MODEL: z.string().default("gemini-3.5-flash-lite"),
  GEMINI_FAST_MODEL: z.string().default("gemini-3.1-flash-lite"),
  GEMINI_REASONING_MODEL: z.string().default("gemini-3.8-flash"),
  GEMINI_EMBED_MODEL: z.string().default("gemini-embedding-2"),
  DEMO_USERNAME: z.string().min(1),
  DEMO_PASSWORD: z.string().min(8),
  DAILY_BUDGET_USD: z.coerce.number().default(0.25),
  UPSTASH_REDIS_REST_URL: z.string().optional(),
  UPSTASH_REDIS_REST_TOKEN: z.string().optional(),
  EVENT_TRANSPORT: z.enum(["inline", "qstash"]).default("inline"),
});

export const env = schema.parse(process.env);
