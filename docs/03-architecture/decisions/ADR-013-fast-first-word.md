# ADR-013: Search starts at the same time as the planner, and speed is measured from day 1

- **Status:** Accepted
- **Date:** 29 Dec 2026
- **Source:** the honest review of the architecture (29 Dec)

## Context
Before the first word, a request passed the guard, a possible database wake-up, the planner model call, the search and the composer call, one after another. The "< 3 s to first word" target was never measured.

## Decision
1. **Speculative search:** the KB search (embedding + hybrid query) starts in parallel with the planner on every text message. If the planner picks search_kb, the results are already there; if not, they are discarded (cost under $0.0001).
2. **Greetings skip the planner** using a tiny rule list (hi, thanks, bye).
3. **Warm-up:** `/api/health` touches Postgres and Redis. An uptime ping every 5 minutes on 2–3 Jan keeps Neon awake during judging.
4. **Measure from day 1:** time to first word is logged per message and shown as p50/p95 on the Ops tab. The target stays < 3 s at p95 and the video will quote the measured number, not the target.

## Consequences
- Saves the search time (about 300–600 ms) on most questions.
- The planner still decides, so behaviour stays testable.
- The warm-up ping uses some Neon compute hours (well inside the free 100).

## Alternatives considered
Drop the planner and use one model call with tool calling: less control and harder to test. Accept the latency: risky for the working-product score.
