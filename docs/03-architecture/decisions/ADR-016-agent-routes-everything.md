# ADR-016: The planning agent routes every message

**Status:** Accepted (30 Dec). Replaces the fast path in ADR-013 and ADR-015.

## Problem
To get a faster first word, ADR-015 added two rule-based shortcuts that skipped the planner: a greeting regex and a keyword regex. Greetings and off-topic messages also got fixed, pre-written replies. This broke the submitted architecture ("every message goes through the same steps, a planner decides which tools to call"). A live test also found two real bugs:
- "find React jobs" loaded the last saved resume profile and returned AI jobs. `find_jobs` could only search with a profile, so the planner had no way to say "search for React".
- Follow-ups like "which skills should I highlight?" re-ran the whole job search (about 12 s).

## Decision
1. **The planner (Gemini 3.1 Flash Lite, JSON schema) decides every message**: its category, its tools, a standalone rewrite of follow-ups, and `jobQuery`. No regex routing and no canned replies. Small talk and off-topic replies are written by the composer under its rules.
2. **Speculative composer.** When nothing is attached, the composer starts at the same moment as the planner, with the whole KB, and its output is held in a buffer. If the plan needs only the KB (or is small talk or off-topic), the buffer is released. If the plan needs other tools, the stream is cancelled with an AbortSignal. The first word therefore arrives at max(planner, composer), not planner + composer.
3. **Tools:** `search_kb`, `analyse_resume`, `get_profile`, `find_jobs` (now takes `jobQuery`: keyword search, works with no resume), and `recall_jobs` (the jobs already shown in this conversation).
4. **Scanned PDFs:** when a PDF has no text layer, Gemini reads the page images (`resume_ocr` stage, logged with its cost).

## Kept on purpose
- **Job scores combine Gemini's judgement (40%) with skill overlap, experience fit and location (60%).** This is a scoring tool the agent calls, not routing. Without it, Gemini alone ranked a 5 to 8 year lead role first for a fresher in testing. The re-rank model writes every "why" and "missing skills" line.
- **Guards stay in code:** login, rate limit, budget, file checks, the `post_job` block and the number check (ADR-012). Safety checks should not depend on a model's mood.
- **An attached file is always read**, even if the plan forgets `analyse_resume`.

## Results (local, 30 Dec)
- Planner picked the right route in all 13 test messages: greeting, off-topic, prompt injection, KB, follow-ups, the guide's three keyword job searches, a text resume, a scanned resume, a jobs follow-up, and "find me jobs" with nothing attached (asks for a resume or a role).
- All 30 jobs returned across the guide's five MCP example prompts had their alumnx.com link.

## Cost of the change
- Every message now pays for a planner call (about $0.0002).
- When the plan needs tools, the speculative composer is cancelled. Tokens already generated are still billed (usually under 50).
