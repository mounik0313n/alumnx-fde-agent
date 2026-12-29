# ADR-003: Hybrid retrieval over a section-aware KB index, not the whole KB in every prompt

- **Status:** Accepted, then amended by [ADR-014](ADR-014-retrieval-by-eval.md): the day-1 eval decides between this and the whole KB
- **Date:** 29 Dec 2026

## Context
The KB is about 8k tokens. Sending all of it every time is simple, but it costs more per question, can't cite where an answer came from, and has no built-in way to decide 'this isn't covered'.

## Decision
Split the KB by headings, rewrite table rows as sentences, add a breadcrumb to each chunk. Run vector search (embedding-2, HNSW) and Postgres full-text search, merge them with reciprocal rank fusion, keep the top 5, and refuse below a score threshold. Answers must cite the chunk ids they used.

## Consequences
- About 3× fewer input tokens per answer.
- Answers carry their source, and the bot can refuse honestly.
- Costs one ingest script.
- The eval compares this against sending the whole KB, so the choice rests on numbers.

## Alternatives considered
Whole KB in every prompt: simplest, but with the drawbacks above. Vector search only: misses exact terms like ₹ amounts and names.
