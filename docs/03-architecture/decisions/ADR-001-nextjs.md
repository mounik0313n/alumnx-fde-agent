# ADR-001: Next.js full-stack app on Vercel

- **Status:** Accepted
- **Date:** 29 Dec 2026

## Context
A solo build has 4.5 days. The app needs a chat UI, streaming APIs, a dashboard and file upload. Judges want one live URL.

## Decision
One Next.js 15 (TypeScript) app: the React UI and route handlers in one codebase, deployed to Vercel (Hobby) in `sin1`, Singapore.

## Consequences
- One deploy, one set of environment variables, one language end to end.
- Streaming is built in.
- Vercel Hobby gives functions up to 300 s, but only **4.5 MB request bodies**, so resumes are capped at 4 MB.
- Cron runs at most once a day on Hobby, so background work uses `after()` plus a sweep.

## Alternatives considered
FastAPI + React: two deploys, two languages, CORS. Python parses documents better, but `unpdf` and `mammoth` cover what we need.
