# ADR-012: The grounding check also verifies every number, date and amount

- **Status:** Accepted
- **Date:** 29 Dec 2026
- **Source:** the honest review of the architecture (29 Dec)

## Context
The first grounding check only confirmed that cited chunks were retrieved. A model could cite the fees section and still state a wrong fee. Wrong fees and dates are the most damaging errors for Alumnx.

## Decision
After the composer finishes, code extracts every number, date, ₹ or $ amount, percentage and email from the answer and checks that each one appears in the cited chunks (after normalising formats such as "₹25,000" vs "25000 INR" and "18 Jan" vs "January 18"). If any is missing, the reply is regenerated once with the instruction to use only figures from the sources. If it still fails, the safe refusal is sent. The failure is logged.

## Consequences
- Catches the most harmful hallucinations with plain code, no extra model call.
- Because the reply streams, the check runs on the finished text: a failed check replaces the streamed text with the refusal and a note. Expected to be rare; the rate is shown on the Ops tab.
- Does not verify wording or claims without numbers. That is what the 30-question eval measures.

## Alternatives considered
A second model call to judge faithfulness: slower and costs more on every answer. No check: wrong fees reach users.
