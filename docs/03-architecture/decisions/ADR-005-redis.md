# ADR-005: Upstash Redis for short-lived state; Postgres as the record of truth

- **Status:** Accepted
- **Date:** 29 Dec 2026

## Context
Serverless functions run as many separate copies, so in-memory rate limits and caches don't work across them. Doing it all in Postgres would add writes and keep Neon awake.

## Decision
Upstash Redis (free plan, REST over TLS) for rate limits, daily budgets, idempotency, answer, embedding and MCP caches, locks and the circuit breaker. No personal data in Redis. A TTL on every key. If Redis is down, the app keeps working with safe fallbacks.

## Consequences
- Real production behaviour for $0. The 500K commands a month covers about 60K messages.
- One more service to sign up for and monitor.

## Alternatives considered
Postgres-only: workable at this scale, but noisier and slower. Vercel KV / Edge Config: KV is Upstash underneath; Edge Config isn't built for counters.
