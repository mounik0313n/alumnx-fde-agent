# Observability

At this scale we don't pay for an observability platform. We get the same answers from our own tables plus Vercel logs.

## Signals

| Signal | Where | Used for |
|---|---|---|
| Every model call: stage, model requested/used, tokens (in, out, thinking, cached), cost, latency, status | `llm_usage` | Cost dashboard, latency figures, error rates, fallback frequency |
| Every tool call: tool, status, latency, cache hit | `tool_calls` | Tool reliability, cache hit rate |
| Request logs: JSON with `requestId`, `userId` (internal id), route, status, duration | Vercel function logs | Debugging. **No message text, resume text or secrets in logs.** |
| Health of Postgres, Redis, Gemini and MCP | `/api/health` (JSON, 200 or 503) | Pre-demo check, uptime ping |
| Grounding refusals and "not in the KB" rate | `messages.payload` flags | Answer quality: spotting KB gaps |
| Job click-through | `job_events` | Match quality |
| AI–human sentiment agreement | `feedback` + `sentiment_evaluations` | Trust in the AI evaluator |

## Admin views

The dashboard "Ops" tab shows:
- p50 and p95 latency by stage, and **time to first word per message, from day 1** (ADR-013)
- grounding failures, including the number check (ADR-012)
- error rate by stage
- how often each fallback model was used
- cache hit rates
- spend today against the budget
- the slowest 10 messages

## Alerts (low cost)

- **Gemini:** a billing budget alert at $5.
- **Uptime:** an optional free external uptime ping on `/api/health` every 5 minutes. It also keeps Neon warm during judging, at the cost of compute hours; use it only on 2–3 Jan.
- **CI:** a failed main build emails the repo owner (GitHub default).
