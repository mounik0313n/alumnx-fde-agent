# Documentation map

Read in this order if you're new: **honest review → as-is → to-be → decoupled architecture → build plan.**

| Folder | Documents | What it answers |
|---|---|---|
| `01-requirements/` | [requirements.md](01-requirements/requirements.md), [feature-checklist.md](01-requirements/feature-checklist.md) | What the brief demands, with IDs and the scoring map |
| `02-analysis/` | [as-is.md](02-analysis/as-is.md), [to-be.md](02-analysis/to-be.md), [gap-analysis.md](02-analysis/gap-analysis.md), [honest-review.md](02-analysis/honest-review.md) | Where we are, where we're going, what's missing, what could sink us |
| `03-architecture/` | [decoupled-architecture.md](03-architecture/decoupled-architecture.md) (**services, events, data layers**), [architecture.md](03-architecture/architecture.md) (agent, retrieval, job ranking in detail), [decisions/](03-architecture/decisions/README.md) (9 ADRs), [diagrams/architecture.html](03-architecture/diagrams/architecture.html) | How it works and why |
| `04-security/` | [threat-model.md](04-security/threat-model.md), [secrets-and-key-rotation.md](04-security/secrets-and-key-rotation.md) | Threats, controls, secrets, rotation |
| `05-performance/` | [caching-and-redis.md](05-performance/caching-and-redis.md) | Redis keys, TTLs, caching rules, failure behaviour |
| `06-cost/` | [cost-model.md](06-cost/cost-model.md) | Sourced prices, cost per action, budget, free-plan limits |
| `07-data/` | [data-model.md](07-data/data-model.md) | Schemas raw/core/mart/kb, tables, indexes, roles |
| `08-quality/` | [test-and-eval-plan.md](08-quality/test-and-eval-plan.md) | Tests and the evals that prove quality |
| `09-operations/` | [deployment-runbook.md](09-operations/deployment-runbook.md), [observability.md](09-operations/observability.md) | Setup, deploys, rollback, incidents, monitoring |
| `10-delivery/` | [build-plan.md](10-delivery/build-plan.md), [submission-checklist.md](10-delivery/submission-checklist.md), [video-script.md](10-delivery/video-script.md) | Day-by-day plan, what to submit, the video |
| `updates/` | [progress-log.md](updates/progress-log.md), [open-questions.md](updates/open-questions.md) | Every step done so far, and what's still undecided |

**When documents disagree:** decoupled-architecture.md and the ADRs win over architecture.md, which wins over feature-checklist.md.
