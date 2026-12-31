// Grounding check: every cited chunk must have been retrieved, and every number, date, duration,
// amount, percentage and email in the answer, and every Knowledge Base name it uses, must appear in the cited text.

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_RE = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";

const WORD_NUM: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
};
// Units and their short forms ("0-3 yrs" on the job portal must match "0 to 3 years" in an answer).
const UNIT_RE = "(weeks?|wks?|months?|mos?|days?|hours?|hrs?|minutes?|mins?|years?|yrs?|leaders?|sessions?|modules?|seats?)";
const UNIT: Record<string, string> = { wk: "week", mo: "month", hr: "hour", min: "minute", yr: "year" };
const unitOf = (u: string) => { const s = u.replace(/s$/, ""); return UNIT[s] ?? s; };

/** Pulls comparable facts out of text: dates as "d:18-jan", numbers as "n:25000", emails as "e:...". */
export function extractFacts(text: string): Set<string> {
  const facts = new Set<string>();
  let t = text.toLowerCase().replace(/\u00a0/g, " ");

  for (const m of t.matchAll(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g)) facts.add(`e:${m[0]}`);
  t = t.replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g, " ");

  const month = (s: string) => MONTHS[MONTHS.findIndex((m) => s.startsWith(m))];
  // "18 jan", "18th january"
  t = t.replace(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_RE}\\b`, "g"), (_, d, mo) => {
    facts.add(`d:${Number(d)}-${month(mo)}`); return " ";
  });
  // "january 18", "jan 18th"
  t = t.replace(new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, "g"), (_, mo, d) => {
    facts.add(`d:${Number(d)}-${month(mo)}`); return " ";
  });

  // Counts with a unit: "6 weeks", "six-week", "5 leaders", "4 to 5 hours". Small numbers are skipped below,
  // so without this a wrong duration ("8 weeks" when the KB says 6) would pass.
  for (const m of t.matchAll(new RegExp(`\\b(\\d{1,3}|${Object.keys(WORD_NUM).join("|")})\\s*-?\\s*${UNIT_RE}\\b`, "g"))) {
    facts.add(`u:${WORD_NUM[m[1]] ?? Number(m[1])}-${unitOf(m[2])}`);
  }

  // Numbers: "₹25,000", "25000 inr", "rs. 1.5 lakh", "40%", "3 years". Lakh and k are expanded.
  for (const m of t.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(lakhs?|lacs?|k\b|crores?)?/g)) {
    const raw = m[1].replace(/,/g, "");
    let n = Number(raw);
    if (!Number.isFinite(n)) continue;
    const unit = m[2] ?? "";
    if (/^la/.test(unit)) n *= 100_000;
    else if (unit === "k") n *= 1_000;
    else if (/^cr/.test(unit)) n *= 10_000_000;
    // List numbering and tiny counts ("1.", "step 2") are not checked.
    const before = t.slice(Math.max(0, (m.index ?? 0) - 2), m.index);
    const isCurrencyOrPct = /[₹$]|rs\.?\s?$/.test(t.slice(Math.max(0, (m.index ?? 0) - 4), m.index)) || /^\s*%/.test(t.slice((m.index ?? 0) + m[0].length));
    if (n <= 10 && !isCurrencyOrPct && !unit) continue;
    if (/\n\s*$|^$/.test(before) && n <= 20 && !isCurrencyOrPct) continue;
    facts.add(`n:${n}`);
  }
  return facts;
}

/**
 * Names from the Knowledge Base that an answer can mix up: programs, plans, projects, people, organisations, places.
 * A KB answer that uses one must cite a chunk (title or text) that contains it, so "the Mentorship is 6 weeks",
 * backed only by an Accelerator chunk, is caught even though it has the right number. Matched by the distinctive word,
 * so "the Accelerator" and "AI FDE Accelerator" are the same name. A unit test keeps every entry present in the KB.
 */
export const KB_NAMES: [string, RegExp][] = [
  ["AI FDE Accelerator", /\baccelerator\b/],
  ["Personalised AI Mentorship", /\bmentorship\b/],
  ["Placement Support plan", /\bplacement support\b/],
  ["FDE Talent Hunt", /\btalent hunt\b/],
  ["AI Orchard Agent", /\borchard\b/],
  ["Pet Store WhatsApp Agent", /\bpet store\b/],
  ["Vijender Pochampally", /\b(?:vijender|pochampally)\b/],
  ["IIT Guwahati", /\biit guwahati\b/],
  ["SIBM Pune", /\b(?:sibm|symbiosis)\b/],
  ["TCS", /\btcs\b/],
  ["Infosys", /\binfosys\b/],
  ["EPAM", /\bepam\b/],
  ["BuzzBoard", /\bbuzzboard\b/],
  ["HighRadius", /\bhighradius\b/],
  ["Hyderabad", /\bhyderabad\b/],
  ["CS Coworking Spaces", /\bco-?working\b/],
];

/** The KB names a text mentions, as "k:<name>". */
export function namesIn(text: string): Set<string> {
  const t = text.toLowerCase().replace(/personalized/g, "personalised");
  return new Set(KB_NAMES.filter(([, re]) => re.test(t)).map(([name]) => `k:${name}`));
}

export type GroundingResult = { ok: boolean; badCitations: string[]; missingFacts: string[] };

/**
 * @param answer   the model's answer (citation markers removed or not, either works)
 * @param cited    chunk ids the answer cites
 * @param retrieved map of chunk id -> text that was actually given to the model
 * @param extraTrusted other text the answer may quote numbers from (the user's own message, job data)
 */
export function checkGrounding(answer: string, cited: string[], retrieved: Map<string, string>, extraTrusted = ""): GroundingResult {
  // A citation label that matches no chunk is dropped, not trusted. The facts are what must be grounded.
  const badCitations = cited.filter((id) => !retrieved.has(id));
  const sourceText = cited.filter((id) => retrieved.has(id)).map((id) => retrieved.get(id)!).join("\n") + "\n" + extraTrusted;
  const allowed = extractFacts(sourceText);
  const answerFacts = extractFacts(answer.replace(/\[[a-z0-9.\-, ]+\]/gi, " "));
  const missingFacts = [...answerFacts].filter((f) => !allowed.has(f));
  // Names are checked on KB answers only: a job answer may name the candidate's past employers from the resume.
  if (cited.some((id) => retrieved.has(id))) {
    const known = namesIn(sourceText);
    missingFacts.push(...[...namesIn(answer)].filter((n) => !known.has(n)));
  }
  return { ok: missingFacts.length === 0, badCitations, missingFacts };
}
