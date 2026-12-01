# Dry Run

> **Rehearse any review before you submit it.**

An Atlassian Forge app for **Codegeist 2026** (*Apps for Business Teams*). Dry Run learns what a reviewing team (e.g., Legal, Security, Design, Finance) actually objects to from historical Jira review cycles, and surfaces likely objections — each backed by real past review citations — before new work is submitted.

## Status

- **Current Milestone**: Architecture & Forge Platform Feasibility Validation ([spikes/](./spikes/))
- **Next Milestone**: Core Foundation (Forge SQL schema & migrations, LLM cost gateway, Admin console)

## Documentation

- [SPIKES.md](./SPIKES.md) — Platform feasibility spikes (S1–S10), verification evidence, and fallbacks
- [DECISIONS.md](./DECISIONS.md) — Architecture & engineering decision records (ADRs)
- [BACKLOG.md](./BACKLOG.md) — Deferred enhancements and roadmap items

## Core Principles

1. **No citation, no warning** — every objection cites a verified Jira issue key and comment ID.
2. **Permission-aware** — display-time reads use `asUser()`; restricted citations show `"restricted source"` + count only.
3. **Honest numbers** — real backtest results; sample data clearly labelled `"Sample data"`.
4. **Aggregate only** — analysis by review scope/queue, never per individual person.
5. **Cost-guarded** — single Forge LLM gateway with token/cost tracking, hard cap (default $15 through Feb 3, 2027), kill switch, and deterministic BM25/keyword fallback.
6. **Graceful degradation** — preview modules (`rovo:mcp`, Teamwork Graph) never break the core workflow.
7. **Runs on Atlassian** — 100% Forge (Forge SQL, Forge Queues, Forge LLMs); zero external backends, secrets, or third-party model APIs.
8. **Helps submitters, never replaces reviewers** — calm `"likely objections"` copy.
9. **Empty-site ready** — first run reaches a populated playbook and working rehearsal in under 2 minutes with zero LLM calls via precomputed sample fixtures.

## Local Toolchain

- Node.js 24 (`nodejs24.x` Forge runtime)
- TypeScript + Vitest
- Atlassian Forge CLI (`@forge/cli` v16)
