# Environments and deployment runbook

## 1. Environments

| | Local dev | Production |
|---|---|---|
| App | `npm run dev` on localhost:3000 | Vercel, region `sin1` (Singapore) |
| Database | Neon branch `dev` | Neon branch `main` (project `alumnx-assistant`, Singapore) |
| Redis | Upstash, key prefix `ax:dev:` | Upstash, key prefix `ax:prod:` |
| Gemini | Free tier key, **made-up data only** | Paid key (Alumnx credits or billing with a $5 budget alert) |
| Secrets | `.env.local` | Vercel project environment variables (Production) |

## 2. One-time setup checklist

**Who does what.** These steps need *your* sign-in or consent: Upstash, Vercel, GitHub repo creation, billing, rotating the Gemini key. Automation can drive the browser once you're signed in, but you click any consent, terms or billing screen yourself.

1. [ ] **Upstash:** console.upstash.com → Create database → name `alumnx-assistant`, region **AWS ap-southeast-1 (Singapore)** if it's offered, otherwise the nearest → copy the REST URL and token into `.env.local`.
2. [ ] **Neon branches:** create branch `dev` from `main`. Local dev uses the `dev` connection string.
3. [ ] **Neon app role:** run `scripts/sql/create-app-role.sql` as the owner, which creates `app_rw` with read/write on tables only. The runtime `DATABASE_URL` uses `app_rw`.
4. [ ] **GitHub:** create the repo `alumnx-fde-agent`, public (the KB requires public, or Alumnx as a collaborator). Push from the project folder's **own** Git repo, never from `the home folder`, because the home folder is itself a repo.
5. [ ] **GitHub Actions secrets:** `DATABASE_URL_UNPOOLED` (for the migration job). Optionally `GEMINI_API_KEY_EVAL` with a budget cap.
6. [ ] **Vercel, phase 1: one project, `alumnx-web`.** Set `EVENT_TRANSPORT=inline`. **Phase 2 (only if every P0 item is live, ADR-011): add the second project** ([ADR-009](../03-architecture/decisions/ADR-009-decoupled.md)):
   - `alumnx-web`: root `apps/web`.
   - `alumnx-worker`: root `apps/worker`.
   - Both: `"regions": ["sin1"]`; "ignored build step" so each rebuilds only when its own folder or `packages/` changes.
   - Env vars: web gets everything except the QStash *signing* keys; worker gets Gemini, its database role, Redis and the QStash signing keys, but **not** the MCP link.
6b. [ ] **QStash:** console.upstash.com → QStash → copy `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY` and `QSTASH_NEXT_SIGNING_KEY` → create 2 schedules (every 30 min): `/jobs/relay` and `/jobs/refresh-marts` on the worker URL.
6c. [ ] **Local:** `docker compose -f infra/docker-compose.yml up -d` (Postgres + Redis), plus `npx @upstash/qstash-cli dev` for a local QStash.
7. [ ] **Gemini billing:** when the Alumnx credits arrive (or if you enable billing), set a **budget alert at $5**.

## 3. Every deploy

```
git push origin main
  → GitHub Actions: typecheck · lint · unit tests · gitleaks · npm audit (high)
  → migration job: drizzle-kit migrate (owner role, unpooled URL)
  → Vercel builds and deploys main to production
  → smoke test: Playwright against the production URL
```

The first deploy also needs:
- `npm run ingest`: indexes the KB into `main`.
- `npm run seed:demo`: creates the demo admin from `DEMO_USERNAME` and `DEMO_PASSWORD`.

## 4. Before judging (2–3 Jan)

- [ ] **Rotate the keys** (see [secrets-and-key-rotation.md](../04-security/secrets-and-key-rotation.md)) and redeploy.
- [ ] Delete the test conversations in production. Seed 5–8 realistic demo conversations so the dashboard isn't empty, **marked "demo data" on the dashboard**.
- [ ] Warm up: open the URL, ask one question, open the dashboard. Neon sleeps after 5 minutes idle, so the first request is slower.
- [ ] Run the end-to-end smoke test once more and save a screenshot of the result.
- [ ] Check that `/api/health` shows all four dependencies up.

## 5. Rollback

- **Vercel → Deployments → previous deployment → "Promote to Production"**: instant and needs no rebuild.
- If a migration broke something: migrations only add things (columns, tables, indexes) during the hunt, so the old code still runs against the new schema. Never drop or rename a column during the hunt.
- If the KB index is bad: re-run `npm run ingest` with the previous KB file. The answer cache retires itself, because the KB version is in its key.

## 6. Incident quick reference

| Symptom | Check | Action |
|---|---|---|
| Chat shows "AI temporarily unavailable" | `/api/health`, then the `llm_usage` errors in the dashboard detail view | 429: the fallback is already active; wait, or raise the quota. 5xx: wait for Google. A key problem: rotate the key. |
| Jobs "temporarily unavailable" | `/api/health` MCP status; the `ax:prod:cb:mcp` circuit breaker | The portal is down; the breaker retries after 60 s. If it lasts, post in the WhatsApp group. |
| 429 errors for real users | Rate limit too tight? | Raise the limit in the env and redeploy |
| Dashboard empty or slow | Neon compute status | Wake it up; check indexes |
| Cost spike | Dashboard → cost by stage | Find the stage; lower its output cap; check for retry loops |
