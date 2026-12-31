import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";

/** A job as the Alumnx portal returns it, before any ranking. */
export type RawJob = {
  id: string;
  title: string;
  company: string;            // "" when the portal did not say
  location: string;
  mode?: string;              // office | hybrid | remote
  experienceText: string;
  minYears?: number;
  maxYears?: number;
  skills: string[];           // lower case, may be empty (keyword search does not return skills)
  url: string;
  description?: string;
  sources: string[];          // which searches found it, e.g. "resume", "kw:python"
};

// Read-only tools only. Anything else (post_job above all) must never be called from this app.
const ALLOWED_TOOLS = new Set(["search_jobs_by_resume", "search_jobs_by_keyword"]);
export function assertAllowedTool(name: string) {
  if (!ALLOWED_TOOLS.has(name)) throw new Error(`MCP tool "${name}" is not allowed`);
}

const CALL_TIMEOUT_MS = 8_000;
const RETRIES = 2;
const BREAKER_THRESHOLD = 3;
const BREAKER_COOLDOWN_MS = 60_000;

let clientPromise: Promise<Client> | null = null;
let consecutiveFailures = 0;
let openUntil = 0;

export class PortalUnavailableError extends Error {}

/** For tests. */
export function resetMcpState() {
  clientPromise = null; consecutiveFailures = 0; openUntil = 0;
}

// The SDK waits 60 s by default; a cold portal must not eat the whole 60 s function budget.
const CONNECT_TIMEOUT_MS = 5000;

async function connect(): Promise<Client> {
  const raw = process.env.ALUMNX_MCP_URL;
  if (!raw) throw new PortalUnavailableError("jobs portal is not configured");
  const url = new URL(raw);
  try {
    const c = new Client({ name: "alumnx-assistant", version: "0.1.0" });
    await c.connect(new StreamableHTTPClientTransport(url), { timeout: CONNECT_TIMEOUT_MS });
    return c;
  } catch {
    const c = new Client({ name: "alumnx-assistant", version: "0.1.0" });
    await c.connect(new SSEClientTransport(url), { timeout: CONNECT_TIMEOUT_MS });
    return c;
  }
}

function getClient() {
  clientPromise ??= connect().catch((e) => { clientPromise = null; throw e; });
  return clientPromise;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Calls an allowed tool with timeout, retries and a circuit breaker. Returns the text content. */
export async function callTool(name: string, args: Record<string, unknown>): Promise<string> {
  assertAllowedTool(name);
  if (Date.now() < openUntil) throw new PortalUnavailableError("jobs portal circuit open");
  let lastErr: unknown;
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    if (attempt > 0) await sleep(300 * 2 ** (attempt - 1));
    try {
      const client = await getClient();
      const res = await client.callTool({ name, arguments: args }, undefined, { timeout: CALL_TIMEOUT_MS });
      const content = (res.content ?? []) as { type: string; text?: string }[];
      const text = content.filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n");
      if (res.isError) throw new Error(`tool error: ${text.slice(0, 200)}`);
      consecutiveFailures = 0;
      return text;
    } catch (e) {
      lastErr = e;
      clientPromise = null; // reconnect on the next attempt
    }
  }
  if (++consecutiveFailures >= BREAKER_THRESHOLD) openUntil = Date.now() + BREAKER_COOLDOWN_MS;
  // Never surface the URL: SDK errors can contain it.
  throw new PortalUnavailableError(`jobs portal call failed: ${(lastErr as Error)?.name ?? "error"}`);
}

/** "2-5 yrs" | "5+ yrs" | "Fresher" | "0-3 yrs" -> year bounds. */
export function parseExperience(s: string): { minYears?: number; maxYears?: number } {
  const t = s.toLowerCase();
  if (/fresher|entry|intern/.test(t)) return { minYears: 0, maxYears: 1 };
  let m = t.match(/(\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(\d+(?:\.\d+)?)/);
  if (m) return { minYears: Number(m[1]), maxYears: Number(m[2]) };
  m = t.match(/(\d+(?:\.\d+)?)\s*\+/);
  if (m) return { minYears: Number(m[1]) };
  m = t.match(/(\d+(?:\.\d+)?)/);
  if (m) return { minYears: Number(m[1]), maxYears: Number(m[1]) };
  return {};
}

const isAlumnxUrl = (u: string) => {
  try {
    const h = new URL(u).hostname.toLowerCase();
    return (h === "alumnx.com" || h.endsWith(".alumnx.com")) && new URL(u).protocol === "https:";
  } catch { return false; }
};

/**
 * Parses the portal's Markdown list. Observed shapes:
 *   1. **AI Engineer** at Orison InfoSystem
 *      Experience: 2-5 yrs | Location: India | Skills: Python, Machine Learning
 *      Apply: https://alumnx.com/jobs/57937cd2
 *   1. **Data Engineer**
 *      Mode: hybrid | Location: India | Experience: 2+ yrs
 *      Apply: https://alumnx.com/jobs/db5d083d
 * Location can hold several " | " separated places, so segments without a "Key:" join the previous key.
 */
export function parseJobsMarkdown(text: string, source: string): RawJob[] {
  const jobs: RawJob[] = [];
  const blocks = text.split(/\n(?=\s*\d+\.\s+\*\*)/);
  for (const block of blocks) {
    const head = block.match(/^\s*\d+\.\s+\*\*(.+?)\*\*(?:\s+at\s+(.+))?\s*$/m);
    if (!head) continue;
    const fields: Record<string, string[]> = {};
    let key = "";
    const lines = block.split("\n").slice(1).map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      const segs = line.split(/\s+\|\s+/);
      for (const seg of segs) {
        const kv = seg.match(/^([A-Za-z][A-Za-z ]{0,20}):\s*(.*)$/);
        if (kv && !/^https?$/i.test(kv[1])) { key = kv[1].toLowerCase(); (fields[key] ??= []).push(kv[2].trim()); }
        else if (key) (fields[key] ??= []).push(seg.trim());
      }
    }
    const url = (fields.apply?.[0] ?? block.match(/https?:\/\/\S+/)?.[0] ?? "").replace(/[)\].,]+$/, "");
    if (!isAlumnxUrl(url)) continue;
    const id = url.match(/\/jobs\/([\w-]+)/)?.[1] ?? url;
    const experienceText = fields.experience?.join(" ") ?? "";
    const desc = fields.description?.join(" ");
    jobs.push({
      id,
      title: head[1].trim(),
      company: (head[2] ?? fields.company?.join(" ") ?? "").trim(),
      location: [...new Set((fields.location ?? []).filter(Boolean))].join(" | "),
      mode: fields.mode?.[0]?.toLowerCase(),
      experienceText,
      ...parseExperience(experienceText),
      skills: [...new Set((fields.skills ?? []).join(",").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean))],
      url,
      ...(desc ? { description: desc } : {}),
      sources: [source],
    });
  }
  return jobs;
}

/** Merges duplicates by id, keeping the richest fields from each copy. */
export function mergeJobs(lists: RawJob[][]): RawJob[] {
  const byId = new Map<string, RawJob>();
  for (const j of lists.flat()) {
    const prev = byId.get(j.id);
    if (!prev) { byId.set(j.id, { ...j, sources: [...j.sources] }); continue; }
    byId.set(j.id, {
      ...prev,
      company: prev.company || j.company,
      location: prev.location || j.location,
      mode: prev.mode ?? j.mode,
      experienceText: prev.experienceText || j.experienceText,
      minYears: prev.minYears ?? j.minYears,
      maxYears: prev.maxYears ?? j.maxYears,
      skills: [...new Set([...prev.skills, ...j.skills])],
      description: prev.description ?? j.description,
      sources: [...new Set([...prev.sources, ...j.sources])],
    });
  }
  return [...byId.values()];
}

/** Portal answers are cached for 15 minutes under a SHA-256 of the tool and arguments (no raw resume text stored as a key). */
/** Only answers that hold at least one job are cached, so an odd portal reply (an error as text) is not kept for 15 minutes. */
class Uncacheable { constructor(public text: string) {} }
async function cachedTool(name: string, args: Record<string, unknown>): Promise<string> {
  const { cached } = await import("@/server/infra/cache");
  const { sha256 } = await import("@/server/auth/security");
  try {
    return (await cached(`mcp:v1:${name}:${sha256(JSON.stringify(args))}`, 15 * 60, async () => {
      const text = await callTool(name, args);
      if (!parseJobsMarkdown(text, "probe").length) throw new Uncacheable(text);
      return text;
    })).value;
  } catch (e) {
    if (e instanceof Uncacheable) return e.text;
    throw e;
  }
}

export async function searchByResume(resumeText: string, opts: { topN?: number } = {}): Promise<RawJob[]> {
  const text = await cachedTool("search_jobs_by_resume", { resumeText: resumeText.slice(0, 15_000), topN: opts.topN ?? 15 });
  return parseJobsMarkdown(text, "resume");
}

export async function searchByKeyword(keyword: string, opts: { topN?: number } = {}): Promise<RawJob[]> {
  const text = await cachedTool("search_jobs_by_keyword", { keyword: keyword.slice(0, 80).toLowerCase().trim(), topN: opts.topN ?? 10 });
  return parseJobsMarkdown(text, `kw:${keyword}`);
}
