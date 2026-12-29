# Open questions

| # | Question | For | Why it matters | Current assumption | Status |
|---|---|---|---|---|---|
| Q-1 | May our agent use the read-only `match_jobs` tool, or only the two search tools? | Alumnx (WhatsApp group) | Could add candidates | Use only the 2 named tools | Open |
| Q-2 | The KB says the hunt starts 28 Dec and interns are announced by 6 Jan; the guide says 29 Dec and 7 Jan. Which should the bot say? | Alumnx | Answer accuracy is scored | Index the KB; point Talent Hunt questions to the group | Open |
| Q-3 | Should `.doc` (old Word) files be supported? | Alumnx | JOB-01 | PDF and DOCX only, with a clear message for .doc | Open |
| Q-4 | Can the personal MCP link be regenerated if it leaks? | Alumnx | Key rotation | Unknown; treat it as sensitive | Open |
| Q-5 | When do the Gemini credits arrive, and are they on the paid tier? | Alumnx | Privacy (free-tier prompts may be used by Google) and rate limits | Use made-up data until then | Open |
| Q-6 | Move the project off the OneDrive-synced Desktop? | You | Secrets are syncing to the cloud | Recommended: `C:\dev\alumnx-fde-agent`, with the docs left on the Desktop | **Needs your decision** |
| Q-7 | Sign up for Upstash Redis (free)? | You | ADR-005 | Yes | **Needs your action** |
