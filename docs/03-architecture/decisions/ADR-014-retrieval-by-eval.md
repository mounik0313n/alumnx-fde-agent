# ADR-014: The retrieval method is chosen by a day-1 evaluation, not by assumption

- **Status:** Accepted. Amends ADR-003
- **Date:** 29 Dec 2026
- **Source:** the honest review of the architecture (29 Dec)

## Context
The whole KB is about 8,000 tokens. Sending all of it with each question costs about $0.003 per answer on 3.5 Flash-Lite, against about $0.002 with our search. ADR-003's cost argument is therefore weak. The real reasons for search were citations and honest "not in the KB" answers, and both can also work with the whole KB if each section has an id.

## Decision
On day 1 (Tue/Wed), run the 30-question eval twice: (A) hybrid search, top 5 chunks; (B) the whole KB in the prompt, each section tagged with an id the model must cite. Choose by: fact accuracy first, then correct refusals, then p95 latency, then cost. **If B is at least as accurate, ship B**: it is simpler and has no index to maintain. The number check (ADR-012) works the same for both.

## Consequences
- The choice rests on measured numbers, which is what the technical-decisions score rewards.
- If B wins, `search_kb` becomes "load the KB sections" and the pgvector index is kept only for a later, larger KB.
- One extra eval run (well under $0.10).

## Alternatives considered
Keep ADR-003 without testing: defensible on paper but unproven. Whole KB without testing: same problem the other way.
