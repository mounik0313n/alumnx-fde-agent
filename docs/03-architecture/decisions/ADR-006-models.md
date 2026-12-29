# ADR-006: Gemini model per stage, chosen on cost and backed by evals

- **Status:** Accepted
- **Date:** 29 Dec 2026

## Context
Prices (29 Dec 2026): 3.1 Flash-Lite $0.25/$1.50, 3.5 Flash-Lite $0.30/$2.50, 3.8 Flash $1.50/$7.50 from 1 Jan 2027 (thinking billed as output). The 2.5 models are closed to new users. The `-latest` and `3.5-flash` aliases silently point to other versions.

## Decision
3.1 Flash-Lite: planner, sentiment, summary. 3.5 Flash-Lite: composer and profile. 3.8 Flash: job re-rank only, thinking capped at 512. Model ids are pinned. The composer moves to 3.8 Flash only if the eval shows < 90% fact accuracy. Fallbacks: 3.8→3.6 Flash; 3.5 Flash-Lite↔3.1 Flash-Lite.

## Consequences
- About $0.002 per KB answer and $0.017 per resume.
- Quality is protected by the evals, not assumed.

## Alternatives considered
3.8 Flash everywhere: about 3.5× the cost per answer, plus thinking overhead.
