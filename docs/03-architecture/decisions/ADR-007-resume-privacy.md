# ADR-007: Resume privacy: in memory only, contact details removed, consent before saving

- **Status:** Accepted
- **Date:** 29 Dec 2026

## Context
Resumes are personal data. Security is scored. Gemini's free tier may use prompts to improve Google's products. The guide forbids testing with other people's resumes.

## Decision
Parse in memory; never store the file or raw text. Replace email, phone, address and URLs with placeholders before Gemini or MCP see the text. Save only the structured profile, with consent, and let the user delete it. Use real resumes only on the paid tier (Alumnx credits).

## Consequences
- Much less data exposed.
- Removing contact details loses nothing the job match needs.
- Users must consent again to reuse a profile in new chats.

## Alternatives considered
Store the files for re-analysis: more risk for little gain.
