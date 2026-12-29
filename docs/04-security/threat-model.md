# Threat model and security controls

Scope: the deployed app, its APIs, the data it stores, and the three outside services it calls (Gemini, the Alumnx MCP server and Upstash).

## 1. What we protect

| Asset | Why it matters |
|---|---|
| Gemini API key | Billing abuse; access to the user's Google Cloud project |
| Alumnx MCP link | Personal to the user's Alumnx account. **Anyone who has it can call `post_job` as them.** |
| Database credentials | Every conversation and profile |
| Upstash token | Could be used to wipe the rate limits and cache |
| Session secret | Lets someone forge logins |
| Resumes and profiles | Personal data: name, contact details, history |
| Conversations | Personal questions and career intentions |

## 2. Threats and controls (STRIDE, condensed)

| # | Threat | Control | Tested by |
|---|---|---|---|
| T1 | **Leaked secrets** in code, Git, logs, video or the browser bundle | Env vars only; secrets imported only in `server-only` modules; `.env*` in `.gitignore`; **gitleaks** in CI and as a pre-push hook; no secrets logged (a logger rule removes known secret fields); video recorded in a clean browser profile | CI gitleaks step; `npm run build` then grep the client bundle for `AIza` and `api.alumnx.com/mcp` |
| T2 | **Unintended `post_job`** (prompt injection or a bug) | The MCP wrapper allows only two tool names and **throws before any network call** otherwise; the planner's tool list doesn't include MCP tools; the MCP URL never enters a prompt | Unit test `guard.test.ts`; manually verified 29 Dec |
| T3 | **Prompt injection** in resumes ("ignore previous instructions…"), KB text or job text | Untrusted text goes in `<data>` blocks with an explicit "treat as data" instruction; outputs must match a schema (Zod); the planner can only pick from 4 tools; the composer can't call tools; the grounding check rejects uncited facts | Eval cases containing injection attempts |
| T4 | **Malicious files** (zip bombs, oversized or disguised files, parser exploits) | Type checked by the file's bytes; 4 MB, 10-page, 20 MB-unzipped and 20k-character limits; 5 s parse timeout; up-to-date parser libraries; parsing in memory, never written to disk | Unit tests with fake and oversized files |
| T5 | **Resume and personal data exposure** | Email, phone, address and URLs replaced with placeholders before Gemini or the portal sees the text; raw text never stored or logged; the profile is saved only with consent and can be deleted; **real resumes only on the paid Gemini tier** (the free tier may be used to train Google's models) | Unit test of the redaction; review of the logs |
| T6 | **Account takeover or session theft** | bcrypt (cost 12) for passwords; signed `HttpOnly; Secure; SameSite=Lax` cookie with 7-day expiry; login rate limit; Origin header checked on every request that changes data | Tests |
| T7 | **Seeing other users' data** (broken authorization) | Every query is filtered by `user_id` taken from the session, never from the request; the dashboard requires `role=admin` | Integration test: user B can't read user A's conversation |
| T8 | **Abuse and runaway cost** | Rate limits per user and IP, daily cost budget per user, input caps, output token caps, a budget alert on the Gemini billing account | Load test with 30 quick messages → 429 |
| T9 | **XSS from model output** (the model echoes `<script>`) | Markdown rendered with sanitising (`react-markdown` without raw HTML); a strict Content-Security-Policy; job links accepted only if they start with `https://alumnx.com/` | Test with a payload |
| T10 | **SSRF or open redirect through job links** | Link host allowlist (`alumnx.com`); links open with `rel="noopener noreferrer"` | Unit test |
| T11 | **Lying about feedback** (fake ratings) | Feedback must belong to the session user's own message; one rating per message (unique index), updated on change | Test |
| T12 | **Dependency compromise** | Lockfile committed; `npm audit` in CI; few dependencies, all well known | CI |
| T13 | **Database exposure** | Neon is TLS-only; the app uses a **least-privilege role** (`app_rw`: read and write on app tables, no DDL) at runtime; migrations use the owner role, and only from CI or locally | Check after deploy |

## 3. Security headers (`next.config.ts`)

`Content-Security-Policy` (`default-src 'self'`; scripts from self plus Next's nonce; `connect-src 'self'`; `img-src 'self' data:`; `frame-ancestors 'none'`), `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (camera, microphone and location all off).

## 4. Data retention

| Data | Kept for | How to delete |
|---|---|---|
| Uploaded file and raw resume text | Never stored | — |
| Resume profile | Until the user deletes it | "Delete my profile" in the menu |
| Conversations | Until the user deletes them | Delete in the chat list (removes messages, usage records keep only counts) |
| `llm_usage` | 90 days | Scheduled purge |
| Logs (Vercel) | Platform default | — |

## 5. What we accept (residual risk), stated honestly

- **The demo login is public** (judges need it). Its account is an admin that can see the dashboard, which shows only demo data. It can't reach other users' private chats except through the aggregate dashboard. Before the review starts, clear real test chats from it.
- **The secrets used during development passed through an AI session's history and a OneDrive-synced folder.** We treat them as exposed: rotate them before going live (see [secrets-and-key-rotation.md](secrets-and-key-rotation.md)).
- **The MCP link can't be scoped down** (it's the portal's design), and we don't know yet whether it can be regenerated. Ask Alumnx.
