# Submission checklist

## A. Architecture form: due Fri 2 Jan (aim for Wed 30 Dec)

- [ ] Form: https://forms.gle/6LDgVJLk9NKWiH869
- [ ] Attach: screenshots of the three diagrams from `docs/03-architecture/diagrams/architecture.html`. Open it in a browser at full width and screenshot each figure. Add the private artifact link only if you've shared it from claude.ai.
- [ ] One-paragraph summary: use the top paragraph of the diagram page.
- [ ] Screenshot the confirmation → save to `docs/10-delivery/confirmations/`.

## B. Deliverables form: due Sun 3 Jan, 23:59:59 IST (aim for 21:00)

- [ ] Form: https://forms.gle/qhPwLFgRcu87NuwNA
- [ ] **Deployed URL** works in a private window on a phone and on a laptop.
- [ ] **Test login** (username and password) is in the form **and** shown on the login page.
- [ ] **GitHub URL:**
  - the repo is public
  - the README covers: problem → demo link and login → features → architecture (diagram) → decisions (links to the ADRs) → eval results → costs → security → how to run locally → env vars → tests
  - a fresh clone runs by following the README
  - gitleaks is clean on the full history
- [ ] **Video:**
  - 2–3 minutes and viewable by anyone with the link
  - no keys, `.env` files or terminals with secrets on screen
  - recorded in a clean browser profile
- [ ] Screenshot the confirmation → `docs/10-delivery/confirmations/`.

## C. Rules re-check (last thing before submitting)

- [ ] `post_job` never called: grep the logs and `tool_calls` for it; the guard test passes.
- [ ] Only made-up resumes used in testing.
- [ ] No keys or MCP link in the repo, video or screenshots.
- [ ] Keys rotated after development.
