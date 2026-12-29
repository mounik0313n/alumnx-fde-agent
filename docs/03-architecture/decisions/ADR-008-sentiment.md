# ADR-008: Human feedback and AI sentiment in separate tables

- **Status:** Accepted
- **Date:** 29 Dec 2026

## Context
The guide requires that 'Human provided' and 'AI evaluated' are clearly told apart.

## Decision
`feedback` (human) and `sentiment_evaluations` (AI) are separate tables. Combined satisfaction uses the human rating where there is one, otherwise the AI's. The dashboard shows how often the AI agrees with humans.

## Consequences
- The two can't be confused in queries.
- The agreement figure shows whether the AI evaluator can be trusted.

## Alternatives considered
A single table with a `source` column: easy to mix up in queries.
