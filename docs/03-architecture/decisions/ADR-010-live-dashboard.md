# ADR-010: The dashboard reads the main tables directly, so it is never behind

- **Status:** Accepted. Amends ADR-009 (dashboard part)
- **Date:** 29 Dec 2026
- **Source:** the honest review of the architecture (29 Dec)

## Context
With ADR-009 the dashboard read `mart` views refreshed every 1–2 minutes. A judge who chats and then opens the dashboard would not see their own conversation and would think it is broken. Our data is tiny (hundreds of rows), so the separate views buy nothing yet.

## Decision
The dashboard API queries the `core` tables directly with indexed SQL (by `created_at`, `category`, `conversation_id`). No 60-second cache: the cache key includes the latest message id, so a new message always shows. The `mart` schema and its views are **deferred**: we add them only if a dashboard query goes over 300 ms.

## Consequences
- A judge's chat appears on the dashboard immediately.
- One less moving part (no refresh job, no lag banner).
- If data grows, the switch to `mart` views is ready because queries already sit in one module.

## Alternatives considered
Keep `mart` views with a "Refresh now" button: still shows stale data first, and adds a refresh job to keep working.
