# Dry Run

> **Rehearse any review before you submit it.**

An Atlassian Forge app for **Codegeist 2026** (*Apps for Business Teams*). Dry Run learns what a reviewing team (e.g., Legal, Security, Design, Finance) actually objects to from historical Jira review cycles, and surfaces likely objections — each backed by real past review citations — before new work is submitted.

## Status

- **Completed**: Platform Feasibility Spikes ([spikes/](./spikes/)), Core Foundation, History Ingestion, Extraction & Playbooks, Rehearsal Engine & Backtest, Product UI, Agent Surface (`rovo:agent` "Dry Run Coach", 4 reusable actions `get-playbook` / `rehearse-issue` / `explain-objection` / `list-top-returns`, `rovo:mcp` tools, `graph:connector` playbook publishing), and Security/Privacy/Cost Hardening & Marketplace Preparation (**Feature Freeze**)
- **Next**: Live Production Deploy, Clean-Site Install Verification, Marketplace Partner Portal Submission, and Codegeist 2026 Submission Pack

## Quick Start on a Fresh Jira Cloud Site (< 2 Minutes, $0.00 LLM Spend)

1. Install **Dry Run** on your Jira Cloud site (via Marketplace / Forge installation link).
2. Open any Jira project and select **Dry Run** in the project sidebar — the **Quick Setup Wizard** opens automatically when no review scopes exist yet.
3. Click **Load Sample Data (0 LLM Calls)** to populate a realistic *Marketing → Legal Review Queue* playbook (5 cited recurring objection categories) and chronological 80/20 backtest immediately.
4. Click **Run Rehearsal** inside Step 3 (or open the **Dry Run** panel on any Jira issue) to inspect ranked likely objections, one-line fix hints, and verified past review citations.
5. *(Optional — Live History)* Open **Jira Apps → Dry Run Admin** to configure a real Jira project/queue scope, run a resumable backfill, adjust the hard LLM spend cap (default `$15.00` through `2027-02-03`) or kill switch, and inspect Rovo / MCP / Teamwork Graph integration status.

## Architecture Overview

- **Runtime**: 100% **Runs on Atlassian** — Forge native Node.js 24 (`nodejs24.x`), TypeScript, UI Kit (`@forge/react`), Forge SQL (`@forge/sql`, MySQL engine), Forge Queues (`@forge/events`), Forge LLMs (`@forge/llm`), and Teamwork Graph (`@forge/teamwork-graph`). Zero external backends, zero `permissions.external`, and minimum scopes (`storage:app`, `read:jira-work`).
- **Single LLM Gateway**: All Forge LLM calls route exclusively through [`src/lib/llm-gateway.ts`](./src/lib/llm-gateway.ts), enforcing the admin kill switch, hard USD budget cap (default `$15.00` through `2027-02-03`), dynamic credit-to-USD pricing, token/cost logging in `spend_ledger`, timeouts, and deterministic BM25 fallback hooks.
- **Database Schema**: 9 idempotent migrations in [`src/db/migrations.ts`](./src/db/migrations.ts) (`settings`, `scopes`, `cycles`, `categories`, `objections`, `checks`, `backtests`, `spend_ledger`, `backfill_jobs`) — stores Jira IDs and short paraphrases only, never raw comment text or PII.
- **Permission & Redaction Controls**: Restricted Jira comments (`visibility` set) are skipped at ingestion; display-time `asUser()` visibility checks mask unauthorized citations to `"Restricted source"` even on cached checks; [`src/lib/logger.ts`](./src/lib/logger.ts) automatically redacts comment text, emails, author identifiers, prompts, and credentials before emission.

## Documentation

- [docs/PRIVACY.md](./docs/PRIVACY.md) — Plain-language Privacy Policy, table-by-table storage disclosure, and AI/redaction guarantees
- [docs/SECURITY.md](./docs/SECURITY.md) — Runs on Atlassian zero-egress security architecture & least-privilege scope justifications
- [docs/COST_AND_LIMITS.md](./docs/COST_AND_LIMITS.md) — Measured unit costs, `$15.00` worst-case spend ceiling proof, and Forge platform limits matrix
- [docs/MARKETPLACE_SUBMISSION.md](./docs/MARKETPLACE_SUBMISSION.md) — Marketplace listing copy, Privacy & Security tab copy, and clean-instance verification runbook
- [docs/MCP_SETUP.md](./docs/MCP_SETUP.md) & [docs/SKILL.md](./docs/SKILL.md) — External MCP client (`rovo:mcp`) setup and agent skill reference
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
