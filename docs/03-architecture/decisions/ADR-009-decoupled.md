# ADR-009: Event-driven design with 2 deployed services and staged data layers

- **Status:** Accepted (replaces the single-app deploy in ADR-001; Next.js stays), then amended by [ADR-010](ADR-010-live-dashboard.md) (dashboard reads live tables) and [ADR-011](ADR-011-staged-worker.md) (worker runs inside web until phase 2)
- **Date:** 29 Dec 2026

## Context
You want a decoupled, production-style architecture like a reference data-pipeline diagram (Kafka, S3, Snowflake, dbt, Airflow, Docker, Power BI). Constraints: $0 infrastructure, 4.5 days, solo, and a streamed reply in under 3 seconds.

## Decision
- Two deployed services from one monorepo: `apps/web` (UI, chat API, agent in the request path) and `apps/worker` (event consumers and scheduled jobs).
- They communicate only through **events on Upstash QStash**, using the outbox pattern, signed delivery, retries and a dead-letter queue.
- Data in staged layers inside Neon Postgres: `raw` → `core` → `mart`, plus `kb`. The dashboard reads `mart` only.
- Shared code in packages, with boundary rules enforced by linting.
- Docker Compose for local dev.

## Consequences
- Background failures can't break chat. The worker deploys and rolls back on its own.
- Dashboard queries never touch the transactional tables.
- About +3 h of setup. The dashboard lags 1–2 minutes (debounced refresh, plus a refresh button).
- QStash free quota: 1,000 deliveries a day, or about 350 chat messages a day. The fallback is inline `after()` processing.

## Alternatives considered
- **Modular monolith:** fastest, but there's no isolation between the request path and background work, and you asked for decoupled.
- **Full microservices with Kafka, a warehouse and Airflow:** 2–3 days of infrastructure and $20–100+ a month. It can't ship by 3 Jan, and it adds a network hop to the latency-critical path.
- **The agent as its own service:** rejected for now. It adds a hop to every message. The `packages/agent` boundary keeps it splittable later.
