// Runs the resume -> jobs pipeline on the fictional test resumes and compares with the portal's own order.
// Usage: npx tsx --env-file=.env.local scripts/eval-jobs.mts
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import { buildProfile, extractResumeText, findJobs, stripContactDetails } from "../src/server/jobs/index";
import { searchByResume } from "../src/server/jobs/mcp";

const files = ["test-data/resumes/riya-sample-ai-engineer.pdf", "test-data/resumes/karan-placeholder-frontend.pdf"];
const results: unknown[] = [];

for (const path of files) {
  const t0 = Date.now();
  const buf = await readFile(path);
  const text = await extractResumeText(new File([buf], basename(path), { type: "application/pdf" }));
  const { profile, usage } = await buildProfile(text, {});
  const tProfile = Date.now();
  const out = await findJobs(profile, text, {});
  const tJobs = Date.now();
  const usages = [usage, ...out.usages];
  const cost = usages.reduce((s, u) => s + u.costUsd, 0);
  const portal = (await searchByResume(stripContactDetails(text)).catch(() => [])).slice(0, 6);

  console.log(`\n=== ${basename(path)} ===`);
  console.log(`profile: ${profile.headline} | ${profile.yearsExperience} yrs | ${profile.locations.join(", ") || "-"}`);
  console.log(`skills: ${profile.skills.slice(0, 12).join(", ")}`);
  console.log(`roles: ${profile.roles.join(", ")}`);
  console.log(`pool: ${out.debug?.pool ?? 0}${out.note ? ` | note: ${out.note}` : ""}`);
  for (const [i, j] of (out.debug?.ranked ?? []).entries()) {
    const r = j.rule;
    console.log(`${i + 1}. [${j.score}${j.stretch ? " stretch" : ""}] ${j.title} @ ${j.company} (${j.experience}, ${j.location})`);
    console.log(`   gemini=${j.gemini ?? "-"} skills=${r.skills.toFixed(2)} exp=${r.experience.toFixed(2)} loc=${r.location.toFixed(2)} | ${j.why}`);
  }
  console.log("portal order:", portal.map((j) => `${j.title} @ ${j.company}`).join(" ; "));
  console.log(`cost $${cost.toFixed(5)} | profile ${tProfile - t0} ms | jobs ${tJobs - tProfile} ms | total ${tJobs - t0} ms`);
  console.log("stages:", usages.map((u) => `${u.stage}:${u.model}:${u.inputTokens}/${u.outputTokens}/${u.thinkingTokens}:${u.latencyMs}ms`).join(" "));
  results.push({ file: basename(path), profile, jobs: out.jobs, ranked: out.debug?.ranked, note: out.note, portalTop6: portal,
    usages, costUsd: cost, latencyMs: { profile: tProfile - t0, jobs: tJobs - tProfile, total: tJobs - t0 } });
}

await mkdir("eval-results", { recursive: true });
await writeFile("eval-results/jobs.json", JSON.stringify({ ranAt: new Date().toISOString(), results }, null, 2));
console.log("\nSaved eval-results/jobs.json");
process.exit(0);
