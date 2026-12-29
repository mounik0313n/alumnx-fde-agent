# Secrets: where they live and how to rotate them

## 1. Inventory

| Secret | Env var | Where it lives | Who can see it | Rotate how |
|---|---|---|---|---|
| Gemini API key | `GEMINI_API_KEY` | `.env.local` (dev), Vercel env (prod) | Server only | AI Studio → API keys → Create a new key in a **new project made just for this app** → add an API restriction for the Generative Language API → update Vercel → delete the old key |
| Alumnx MCP link | `ALUMNX_MCP_URL` | same | Server only | Unknown whether it can be regenerated. Ask in the WhatsApp group. |
| Neon owner URL | `DATABASE_URL_UNPOOLED` | `.env.local` and the CI secret for migrations **only** | Migrations | Neon console → Roles → `neondb_owner` → Reset password |
| Neon app URL | `DATABASE_URL` | Vercel env | Server only | Create the role `app_rw` with read/write on tables and no DDL; reset its password the same way |
| Upstash token | `UPSTASH_REDIS_REST_TOKEN` (+ `_URL`) | `.env.local`, Vercel env | Server only | Upstash console → database → Reset token |
| QStash token | `QSTASH_TOKEN` | web (publishing) | Server only | Upstash console → QStash → Reset token |
| QStash signing keys | `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY` | worker (checking signatures) | Server only | Roll keys in the console. The worker accepts current and next, so there's no downtime. |
| Session secret | `SESSION_SECRET` | `.env.local`, Vercel env | Server only | Generate 32 random bytes; changing it logs everyone out |
| Admin and demo password | `DEMO_PASSWORD` (for seeding only) | Vercel env and the submission form | Judges | Re-run the seed with a new value |

## 2. Rules

1. `.env.local` never leaves this machine. **It's in `.gitignore`. Never paste it into chat, a ticket or a screenshot.**
2. `.env.example` lists every variable, with empty values.
3. Separate secrets for dev and prod: different Gemini keys and different Neon branches (`dev` and `main`).
4. CI gets only what it needs (the migration URL as a GitHub Actions secret). The Gemini key goes to CI only if the evals run there, and then a separate eval-only key with a budget cap.
5. gitleaks runs in CI on every push and as a local pre-push hook.

## 3. Rotation needed now (before going live)

During setup on 29 Dec, these values **were shown in an AI assistant's session history** while being copied, and the project folder sits on a **OneDrive-synced Desktop**. Treat them as exposed:

- [ ] Gemini key: create a new one in a dedicated project. The current key is in a project called "test" that may be used elsewhere.
- [ ] Neon: reset the `neondb_owner` password, and create `app_rw` for the app.
- [ ] Ask Alumnx whether the MCP link can be regenerated.
- [ ] After rotating, put the new values **only** in Vercel env and the local `.env.local`, and don't show them on screen.

## 4. OneDrive

The Desktop is synced by OneDrive, so `.env.local` is copied to your Microsoft cloud storage. To stop that, either:
- (a) move the project to a folder that isn't synced, such as `C:\dev\alumnx-fde-agent`, and keep only the docs on the Desktop; or
- (b) accept it. It's your private OneDrive, but that's one more place the keys exist.

**Recommendation: (a) before rotating the keys.**
