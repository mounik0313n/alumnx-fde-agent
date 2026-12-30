import type { ResumeProfile } from "@/server/types";
import type { RawJob } from "./mcp";

const SYNONYMS: Record<string, string> = {
  js: "javascript", "java script": "javascript", ts: "typescript", "node": "node.js", nodejs: "node.js", "node js": "node.js",
  "react.js": "react", reactjs: "react", "react js": "react", "next.js": "nextjs", "next js": "nextjs",
  "vue.js": "vue", vuejs: "vue", "angular.js": "angular", angularjs: "angular",
  ml: "machine learning", dl: "deep learning", ai: "artificial intelligence", "gen ai": "generative ai", genai: "generative ai",
  nlp: "natural language processing", cv: "computer vision", llm: "llms", "large language models": "llms",
  "llm apis": "llms", rag: "retrieval augmented generation", "retrieval-augmented generation": "retrieval augmented generation",
  "vector db": "vector databases", "vector database": "vector databases", py: "python", python3: "python",
  postgres: "postgresql", "postgre sql": "postgresql", mongo: "mongodb", k8s: "kubernetes", "amazon web services": "aws",
  "google cloud": "gcp", "google cloud platform": "gcp", "ms sql": "sql server", "rest": "rest apis", "rest api": "rest apis",
  restful: "rest apis", "restful apis": "rest apis", css3: "css", html5: "html", "tailwind css": "tailwind", tailwindcss: "tailwind",
  "scikit-learn": "scikit learn", sklearn: "scikit learn", "hugging face": "huggingface", "langchain.js": "langchain",
  "ci/cd": "ci cd", cicd: "ci cd", "data structures and algorithms": "dsa", "data structures": "dsa",
};

export function normSkill(s: string): string {
  const t = s.toLowerCase().trim().replace(/\s+/g, " ");
  return SYNONYMS[t] ?? t;
}

/** Experience fit 0..1: 1 inside range, minus 0.25 per year outside, 0.6 when the job states no range. */
export function experienceFit(years: number, job: Pick<RawJob, "minYears" | "maxYears">): number {
  const { minYears: lo, maxYears: hi } = job;
  if (lo === undefined && hi === undefined) return 0.6;
  if (years < 0) return 0.6; // unknown: a keyword search with no resume
  const below = lo !== undefined && years < lo ? lo - years : 0;
  const above = hi !== undefined && years > hi ? years - hi : 0;
  return Math.max(0, 1 - 0.25 * (below + above));
}

/** |profile ∩ job| / |job skills|. Jobs with no listed skills get a neutral 0.5 (keyword search omits skills). */
export function skillOverlap(profileSkills: string[], jobSkills: string[]): { score: number; matched: string[]; missing: string[]; known: boolean } {
  if (jobSkills.length === 0) return { score: 0.5, matched: [], missing: [], known: false };
  const mine = new Set(profileSkills.map(normSkill));
  const matched: string[] = [];
  const missing: string[] = [];
  for (const s of jobSkills) (mine.has(normSkill(s)) ? matched : missing).push(s);
  return { score: matched.length / Math.max(1, jobSkills.length), matched, missing, known: true };
}

const COUNTRIES = new Set(["india", "united arab emirates", "uae", "usa", "united states", "uk", "united kingdom", "singapore", "germany", "canada"]);

/** 1 match or remote, 0.5 unknown, 0.2 mismatch. */
export function locationFit(profileLocations: string[], job: Pick<RawJob, "location" | "mode">): number {
  if (job.mode === "remote" || /remote/i.test(job.location)) return 1;
  const mine = profileLocations.map((l) => l.toLowerCase());
  if (mine.length === 0 || !job.location) return 0.5;
  const places = job.location.toLowerCase().split(/\s*\|\s*|,\s*/).map((s) => s.trim()).filter(Boolean);
  const cities = places.filter((p) => !COUNTRIES.has(p));
  const hit = (p: string) => mine.some((m) => m.includes(p) || p.includes(m.split(",")[0].trim()));
  if (cities.some(hit)) return 1;
  if (cities.length === 0) return places.some(hit) ? 1 : 0.5; // country only, e.g. "India"
  return 0.2;
}

export type RuleScored = RawJob & {
  rule: { experience: number; skills: number; location: number; total: number };
  matchedSkills: string[];
  missingSkills: string[];
  skillsKnown: boolean;
};

export function ruleScore(profile: ResumeProfile, job: RawJob): RuleScored {
  const experience = experienceFit(profile.yearsExperience, job);
  const sk = skillOverlap(profile.skills, job.skills);
  const location = locationFit(profile.locations, job);
  // Same weights as the final blend, without the model share.
  const total = (0.3 * sk.score + 0.2 * experience + 0.1 * location) / 0.6;
  return {
    ...job, rule: { experience, skills: sk.score, location, total },
    matchedSkills: sk.matched, missingSkills: sk.missing, skillsKnown: sk.known,
  };
}

export function blend(geminiFit: number | null, r: RuleScored["rule"]): number {
  const g = geminiFit === null ? r.total * 100 : Math.max(0, Math.min(100, geminiFit));
  return Math.round(0.4 * g + 0.3 * r.skills * 100 + 0.2 * r.experience * 100 + 0.1 * r.location * 100);
}

/** Up to 3 keywords for the portal search: top roles first, then top skills. */
export function pickKeywords(profile: ResumeProfile): string[] {
  const out: string[] = [];
  for (const k of [...profile.roles.slice(0, 2), ...profile.skills, ...profile.roles.slice(2)]) {
    const t = k.trim().toLowerCase();
    if (t.length < 2 || out.includes(t)) continue;
    out.push(t);
    if (out.length === 3) break;
  }
  return out;
}
