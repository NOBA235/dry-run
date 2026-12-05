# Dry Run

> **Rehearse any review before you submit it.**

An Atlassian Forge app for **Codegeist 2026** (*Apps for Business Teams*). Dry Run learns what a reviewing team (e.g., Legal, Security, Design, Finance) actually objects to from historical Jira review cycles, and surfaces likely objections — each backed by real past review citations — before new work is submitted.

## Status

- **Completed**: Platform Feasibility Spikes ([spikes/](./spikes/)), Core Foundation (Forge SQL migrations & typed repositories, single cost-guarded Forge LLM gateway, safe structured logger, Jira Admin UI), History Ingestion (`src/lib/cycles.ts`, idempotent & resumable Forge Queue backfill, Jira incremental sync triggers, zero-LLM sample-data loader), Extraction & Playbooks (`src/lib/prompts.ts`, `src/lib/extraction.ts`, `src/lib/playbook.ts`, `src/lib/eval-harness.ts`), Rehearsal Engine & Backtest (`src/lib/rehearsal.ts` with version-hash caching, display-time `asUser` citation masking, and Okapi BM25/keyword fallback; `src/lib/backtest.ts` with chronological 80/20 split and parameter grid tuner)
- **Next**: Product UI (Issue Panel, Playbooks Page, Backtest Page, 3-Step Onboarding Wizard)

## Architecture Overview

- **Runtime**: Forge native Node.js 24 (`nodejs24.x`), TypeScript, UI Kit (`@forge/react`), Forge SQL (`@forge/sql`, MySQL engine), Forge LLMs (`@forge/llm`)
- **Single LLM Gateway**: All Forge LLM calls route exclusively through [`src/lib/llm-gateway.ts`](./src/lib/llm-gateway.ts), enforcing the admin kill switch, hard USD budget cap (default `$15.00` through `2027-02-03`), dynamic credit-to-USD pricing, token/cost logging in `spend_ledger`, timeouts, and deterministic fallback hooks.
- **Database Schema**: 8 idempotent migrations in [`src/db/migrations.ts`](./src/db/migrations.ts) (`settings`, `scopes`, `cycles`, `categories`, `objections`, `checks`, `backtests`, `spend_ledger`) — stores Jira IDs and short paraphrases only, never raw comment text or PII.
- **Safe Logging**: [`src/lib/logger.ts`](./src/lib/logger.ts) automatically redacts comment text, emails, author identifiers, prompts, and credentials before emission.

## Documentation

- [SPIKES.md](./SPIKES.md) — Platform feasibility spikes (S1–S10), verification evidence, and fallbacks
- [DECISIONS.md](./DECISIONS.md) — Architecture & engineering decision records (ADRs)
- [BACKLOG.md](./BACKLOG.md) — Deferred enhancements and roadmap items

## Local Development & Checks

```bash
pnpm install
pnpm run validate:manifest
pnpm run typecheck
pnpm test
```

For live Forge CLI deployment (`forge lint`, `forge register`, `forge deploy`, `forge install`), use Node.js `>=24.22.1` and authenticate via `npx forge login`.
