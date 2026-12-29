# ADR-017: Guardrails at four points, hashed secrets and caches, and a visible agent trace

**Status:** accepted, 31 Dec 2026

## Context
A review against the internal agent build guide found gaps: no output scan for personal data or secrets, no input
sanitising for invisible characters, no explicit per-run limits, a plain-text demo password in the environment,
an in-memory login throttle (useless across serverless instances), no CSRF check, no security headers, no cache,
no way for a user to delete their data, evals that covered facts but not tool use or safety, no CI, and a UI that
hid what the agent did.

## Decision
- **Guardrails** (`src/server/agent/guardrails.ts`): input sanitiser (NFKC, control, zero-width, bidi and tag
  characters), run limits (3 steps, 9 model calls, 2,000 characters), output redaction (secrets always; emails and
  phones unless they came from trusted text), instruction-leak check. Each firing is stored on the message.
- **Security** (`src/server/security.ts`): scrypt password hash (`DEMO_PASSWORD_HASH`), HMAC-hashed IPs for a
  Postgres login throttle, same-origin check on every state-changing route, CSP/HSTS/frame/nosniff headers.
- **Caches** (`core.cache`): SHA-256-keyed resume profiles (7 days) and MCP answers (15 minutes).
- **Privacy**: delete a chat, delete my data; cost rows kept unlinked so totals stay true.
- **Trace**: the agent emits `plan` and `step` events; the UI shows them live and in "How I answered"; the dashboard
  aggregates routes, guardrails and reports. A kill switch (`JOBS_ENABLED=false`) turns off the portal tool.
- **Evals**: routing (tool use, gate 85%) and safety (red team, gate 100%) suites through the real chat API;
  CI runs types, lint, unit tests and `npm audit`.

## Consequences
- Postgres now holds the cache and throttle that the submitted design put in Redis; one fewer service.
- CSP needs `'unsafe-inline'` for scripts because Next.js injects inline bootstrap scripts and there is no nonce
  middleware; every other directive is strict.
- Model evals are not in CI (they need the Gemini key and the free tier is rate-limited); they run before release.
