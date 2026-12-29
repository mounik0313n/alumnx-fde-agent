# Architecture decision records

Each significant choice, why we made it, and what we rejected. Add a new ADR rather than editing an accepted one.

| ADR | Decision |
|---|---|
| [ADR-001](ADR-001-nextjs.md) | Next.js full-stack app on Vercel |
| [ADR-002](ADR-002-planner-agent.md) | A planner agent with limits, instead of an open agent loop |
| [ADR-003](ADR-003-hybrid-rag.md) | Hybrid retrieval over a section-aware KB index, not the whole KB in every prompt |
| [ADR-004](ADR-004-job-ranking.md) | Job ranking that blends fixed rules with Gemini's re-rank |
| [ADR-005](ADR-005-redis.md) | Upstash Redis for short-lived state; Postgres as the record of truth |
| [ADR-006](ADR-006-models.md) | Gemini model per stage, chosen on cost and backed by evals |
| [ADR-007](ADR-007-resume-privacy.md) | Resume privacy: in memory only, contact details removed, consent before saving |
| [ADR-008](ADR-008-sentiment.md) | Human feedback and AI sentiment in separate tables |
| [ADR-009](ADR-009-decoupled.md) | Event-driven design with 2 deployed services and staged data layers (replaces ADR-001's single deploy) |
| [ADR-010](ADR-010-live-dashboard.md) | The dashboard reads the main tables directly, so it is never behind |
| [ADR-011](ADR-011-staged-worker.md) | Worker code from day 1; it becomes its own service only once the core works |
| [ADR-012](ADR-012-number-check.md) | The grounding check also verifies every number, date and amount |
| [ADR-013](ADR-013-fast-first-word.md) | Search starts with the planner; speed measured from day 1 |
| [ADR-014](ADR-014-retrieval-by-eval.md) | Retrieval method chosen by a day-1 evaluation |
- [ADR-015](ADR-015-build-changes.md): changes made while building (single app, whole KB, 3.1 Flash Lite, fast path, retries)
- [ADR-016](ADR-016-agent-routes-everything.md): the planning agent routes every message (no regex), speculative composer, keyword job search, recall_jobs, scanned PDFs
- [ADR-017](ADR-017-guardrails-security-trace.md): guardrails at four points, scrypt and HMAC, CSRF and headers, hashed caches, delete my data, agent trace UI, routing and safety evals, CI
