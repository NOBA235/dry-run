# Dry Run — Codegeist 2026 Devpost Submission

> **Tagline**: *Rehearse any review before you submit it.*

- **Category**: Apps for Business Teams
- **Installation Link**: `<INSERT_PRODUCTION_FORGE_INSTALL_LINK>`
- **Demo Video (YouTube, Public, < 4:45)**: `<INSERT_YOUTUBE_PUBLIC_URL>`
- **Atlassian Marketplace Listing / AMKT Review Ticket**: `<INSERT_MARKETPLACE_LISTING_OR_AMKT_TICKET_URL>`
- **Source Repository**: `https://github.com/NOBA235/dry-run`

---

## The Problem

Business teams lose days every week to avoidable review ping-pong. A Marketing team sends a campaign brief to Legal, and it comes back three times for the exact same preventable gaps: a missing footer disclaimer, an unsubstantiated *"fastest in the industry"* claim, or a partner logo without written sign-off. The same pattern repeats across Security, Finance, Procurement, and Brand reviews.

Generic checklists fail because every reviewing team has its own real-world standards, exceptions, and pet peeves — and those standards already live scattered across hundreds of past Jira review comments.

## Who It Is For

**Dry Run** is built for **cross-functional business teams on Jira** — Marketing, Operations, HR, Procurement, Product, and the Legal, Security, Design, and Finance teams who review their requests. Submitters fix gaps *before* clicking Submit; reviewers spend less time repeating the same boilerplate comments and more time on nuanced judgment calls.

## How It Works

Dry Run turns a reviewing team's real Jira review history into an evidence-backed pre-submission playbook — with **zero external servers**:

1. **Review Scope Configuration**: An admin maps a Jira project, issue types, and the workflow statuses meaning *Submitted for review*, *Returned*, and *Approved* (e.g., *Marketing → Legal Review Queue*).
2. **History Ingestion & Cycle Detection**: A resumable Forge Queue backfill (`POST /rest/api/3/search/jql` + sub-pagination for issues with >20 comments or changelog items) reconstructs review cycles and attributes eligible non-requester, non-restricted comments within each returned cycle window. Incremental Jira triggers (`ignoreSelf: true`) keep scopes fresh.
3. **Two-Pass Playbook Extraction (`extract-v1` → `canon-v1`)**: Forge LLM extracts structured objections with strict JSON validation and server-side citation verification (**Principle P1 — No citation, no warning**: any item whose `comment_id` was not in the exact input is dropped). A second canonicalization pass merges objections into a concise, readable playbook with verified citations and anti-invention guards.
4. **Pre-Submit Rehearsal (`jira:issuePanel`)**: Before submitting a Jira issue, the requester opens the **Dry Run** panel. One version-hash-cached assessment checks the draft (and linked Confluence page summaries) against the reviewing queue's top recurring categories (`supportThreshold = 3`, `topK = 5`), returning ranked likely objections (*"Returned in 9 of 19 returned requests"*), a one-line fix hint, and verified past review citations (`MKT-102`, comment `c-2-3`). At display time, every citation is checked via `asUser()` — unauthorized sources are masked to `"Restricted source"` plus the count only (**Principle P2**).
5. **Honest Chronological Backtest**: Dry Run splits completed cycles chronologically (**oldest 80% learn, newest 20% test**) and reports real held-out recall and precision in native UI Kit charts, clearly labelling `"Sample data"` and `"Approximate"` when submit-time text is reconstructed (**Principle P3**).
6. **Rovo Coach, MCP & Teamwork Graph**: The same four underlying actions (`get-playbook`, `rehearse-issue`, `explain-objection`, `list-top-returns`) power **Dry Run Coach** (`rovo:agent`), external MCP clients (`rovo:mcp`), and Rovo Search playbook discovery (`graph:connector`).

## How Dry Run Meets the Atlassian Forge Requirement

Dry Run is **100% Runs on Atlassian** — built exclusively on native Atlassian Forge primitives with zero external backends, zero third-party AI APIs, zero hardcoded secrets, and zero `permissions.external` entries:
- **Runtime**: Forge native Node.js 24 (`nodejs24.x`) in TypeScript.
- **UI**: 100% Forge UI Kit (`@forge/react@12.6.0`) with Atlassian Design System tokens and native charts (`HorizontalBarChart`, `BarChart`, `DynamicTable`, `ProgressTracker`, `Modal`).
- **Storage**: Atlassian Forge SQL (`@forge/sql`, MySQL engine) with 9 idempotent schema migrations storing Jira IDs, short anonymized paraphrases, and aggregate counts — never raw comment bodies or PII.
- **Async & Events**: Forge Queues (`@forge/events`, 900s consumer, 15-issue checkpointed batches) and Jira event triggers (`filter.ignoreSelf: true`).
- **AI**: Atlassian Forge LLMs (`@forge/llm`), routed through a single cost-guarded gateway (`src/lib/llm-gateway.ts`) enforcing a default `$15.00` hard cap through Feb 3, 2027, an admin kill switch, and an automatic `$0.00` deterministic BM25 fallback.
- **Least-Privilege Scopes**: Strictly `storage:app` and `read:jira-work` — Dry Run never requests write permissions to Jira issues.

---

## Bonus Prizes Targeted (with Concrete Evidence)

1. **Rovo Bonus Prize (`rovo:agent` + Reusable Actions)**
   - **Evidence**: `manifest.yml` declares `rovo:agent` (`dry-run-coach`, *"Dry Run Coach"*) wired to four reusable `action` modules (`get-playbook`, `rehearse-issue`, `explain-objection`, `list-top-returns`) implemented in `src/lib/agent-actions.ts`. Dry Run Coach always cites real Jira issue keys and comment IDs, masks restricted sources via `asUser()`, refuses politely when no playbook exists, and is verified across 5 realistic conversational flows in `src/lib/__tests__/agent-surface.test.ts`.
2. **MCP Bonus Prize (`rovo:mcp`)**
   - **Evidence**: `manifest.yml` declares `rovo:mcp` (`dry-run-mcp`, *"Dry Run MCP"*) exposing the exact same four actions (`get-playbook`, `rehearse-issue`, `explain-objection`, `list-top-returns`) as MCP tools. External MCP clients can rehearse drafts directly from an IDE or assistant following `docs/MCP_SETUP.md` and `docs/SKILL.md`, with tested P6 `"not available"` graceful degradation if MCP is not enabled on a tenant.
3. **Teamwork Graph Bonus Prize (`graph:connector`)**
   - **Evidence**: `manifest.yml` declares `graph:connector` (`dry-run-playbook-connector`, *"Dry Run Playbooks"*) using `@forge/teamwork-graph` (`src/lib/graph-publisher.ts`) to publish aggregate cited playbook categories (zero raw comments, zero PII) as `atlassian:document` objects with `PROJECT_USERS` permission replication so playbooks appear in Rovo Search. Respects Atlassian's documented mutual-exclusion constraint (`DEC-004`) and degrades cleanly to `"not available"` when Org Admin connector setup is absent.
4. **Atlassian Marketplace Bonus Prize**
   - **Evidence**: Prepared as a **Free** Runs-on-Atlassian app with plain-language `docs/PRIVACY.md`, `docs/SECURITY.md`, `docs/COST_AND_LIMITS.md`, least-privilege scopes (`storage:app`, `read:jira-work`), automated hardening audit (`src/lib/__tests__/hardening-audit.test.ts`), and submission package in `docs/MARKETPLACE_SUBMISSION.md`. Listing / AMKT review-ticket link: `<INSERT_MARKETPLACE_LISTING_OR_AMKT_TICKET_URL>`.

---

## Addressing the Five Judging Criteria (20% Each)

### 1. Technological Implementation
Dry Run exercises the full modern Forge platform coherently without fragile workarounds: `nodejs24.x`, Forge SQL with 9 idempotent migrations and strictly parameterized queries, checkpointed Forge Queue backfills handling Jira's 20-item comment/changelog sub-pagination limit and HTTP 429 `Retry-After` backoff, a single cost-guarded `@forge/llm` gateway (`\$0.00081`/rehearsal on `claude-haiku-5-5`, automatic Okapi BM25 fallback, `\$15.00` hard cap), display-time `asUser()` citation masking even on cache hits, and shared agent actions across `rovo:agent`, `rovo:mcp`, and `graph:connector`. Every invariant is locked by 66 automated unit, evaluation, backtest, UI-state, agent, and security-audit tests.

### 2. Design
Dry Run is built as a complete, cohesive Jira product rather than a prototype. Every surface uses 100% native UI Kit (`@forge/react`) with Atlassian Design System tokens and native charts (`HorizontalBarChart` for playbooks, `BarChart` for backtests, `ProgressTracker` for onboarding, `Modal` for verified citations). Empty sites auto-launch a 3-step Quick Setup Wizard with one-click zero-LLM Sample Data so judges reach a populated playbook and working before/after rehearsal in under two minutes, while every empty, loading, capped, restricted-source, and error state has calm, helpful copy (`"likely objections"`, never `"will be rejected"`).

### 3. Potential Impact
Every mid-to-large organization runs internal approval queues in Jira — Legal, Security, Finance, Brand, Procurement — where repeat rework cycles stall launches for days and burn senior reviewers' time. By learning directly from each team's own ticket history instead of imposing generic templates, Dry Run scales across any business workflow in minutes, never scores or ranks individuals (aggregate queue analysis only), and protects enterprise trust with zero external data egress and display-time permission enforcement.

### 4. Innovation / Idea
Most AI review tools ask a generic LLM to guess what looks wrong — producing noisy, ungrounded advice that teams quickly ignore. Dry Run flips the paradigm with **citation-grounded historical rehearsal**: *no citation, no warning*. Every flagged objection traces back to real past review comments from that exact reviewing queue, is validated quantitatively via a chronological 80/20 held-out backtest (`60.0%` recall / `75.0%` precision / `0` false alarms on approved sample issues; `100%` recall / `100%` precision on the 30-cycle realistic benchmark), and follows submitters seamlessly from Jira issue panels to Rovo Chat and external MCP clients.

### 5. Presentation
Dry Run is built for effortless judge evaluation: a focused sub-4:45 video walks end-to-end from a three-bounce review failure to a citation-backed playbook, a live before/after fix, an honest held-out backtest, and live Rovo/MCP/Teamwork Graph flows. Judges installing on a blank Jira site follow `submission/JUDGE_INSTALL_GUIDE.md` to experience the full product in under two minutes with zero setup friction and `$0.00` LLM spend, backed by transparent privacy, security, and cost documentation.

---

## Honest Notes on Sample Data & Privacy

- **Sample Data Mode** loads a bundled synthetic *Marketing → Legal Review Queue* dataset (30 issues, 19 returned cycles, 5 recurring categories) with **0 LLM calls** and labels every playbook, backtest, and rehearsal clearly with **`Sample data`**.
- **Approximate Backtests** are labelled **`Approximate`** whenever historical submit-time descriptions are reconstructed from final issue fields rather than field-level snapshots.
- **Privacy**: Dry Run never stores raw Jira comment text, never logs PII or prompts, skips restricted comments during ingestion, and analyzes reviewing queues in aggregate only.
