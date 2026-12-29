# ADR-011: Background work is built as worker code, but runs inside the web service until the core works

- **Status:** Accepted. Amends ADR-009 (rollout)
- **Date:** 29 Dec 2026
- **Source:** the honest review of the architecture (29 Dec)

## Context
ADR-009 split the app into a web service and a worker service joined by QStash events. That adds about 4 things that can fail (second deploy, queue, signatures, relay) before the core product works, and the score rewards a working product most (30 of 100).

## Decision
Build the boundary now, switch it on later:
1. Write events to `raw.events` in the same transaction as the message (outbox) from day 1.
2. Write each background job (sentiment, summary, KB ingest) as a handler in `packages/worker`, with no web-service code inside it.
3. **Phase 1:** web calls the handlers itself with `after()` once the reply is sent, and a sweep picks up anything missed.
4. **Phase 2 (Friday 1 Jan, only if all P0 items are live):** deploy `apps/worker` as its own Vercel project and have QStash deliver the events. That is a config switch (`EVENT_TRANSPORT=inline|qstash`), not a rewrite.
5. Every diagram labels the worker "own service from phase 2" until it is really running separately.

## Consequences
- The core ships sooner, with fewer things to break.
- The design story stays true: the code is decoupled from day 1, the deployment follows when it is safe.
- Risk: phase 2 may not happen. Then the submission says so honestly.

## Alternatives considered
Two services from day 1 (ADR-009 as first written): more failure points before the product works. No worker boundary at all: harder to split later and weaker on the technical-decisions score.
