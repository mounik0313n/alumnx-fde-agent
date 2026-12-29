# ADR-002: A planner agent with limits, instead of an open agent loop

- **Status:** Accepted
- **Date:** 29 Dec 2026

## Context
The guide wants 'an agent and its tools'. Open tool-calling loops are flexible, but their cost, latency and failures are hard to predict and test. The KB itself teaches 'agents versus workflows, and when not to use an agent'.

## Decision
The planner (a Lite model, output checked against a schema) chooses up to 3 tool steps. Ordinary code runs them with timeouts, retries and validation. The composer writes the reply from tool results only.

## Consequences
- Cost and latency are bounded, and the planner's routing is tested with 40 labelled cases.
- Cost per stage is clear, and it handles multi-intent messages.
- Downside: less flexible than an open loop. That's acceptable for four tools.

## Alternatives considered
Open loop with function calling: flexible, but risks loops and unpredictable cost. A plain keyword router: can't handle 'fee + jobs' in one message.
