# ADR-004: Job ranking that blends fixed rules with Gemini's re-rank

- **Status:** Accepted
- **Date:** 29 Dec 2026

## Context
Testing on 29 Dec showed the portal's matching ignores experience level: a freshers' role ranked first for a 3-year engineer. The guide gives only basic marks for showing the portal's results unchanged.

## Decision
Fetch candidates from both MCP search tools. Compute rule scores for experience fit, skill overlap and location. Let Gemini 3.8 Flash re-rank the top 15. Blend: 0.40 Gemini + 0.30 skills + 0.20 experience + 0.10 location.

## Consequences
- Explainable, and the rule part can be tested.
- Gemini can't push an absurd experience mismatch to the top.
- The 3.8 Flash re-rank is the most expensive step (about $0.013 per resume), but it's where the quality points are.

## Alternatives considered
Gemini alone: inconsistent and hard to test. Rules alone: miss nuance such as adjacent roles.
