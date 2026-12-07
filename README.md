# Dry Run

> **Rehearse any review before you submit it.**

An Atlassian Forge app for **Codegeist 2026** (*Apps for Business Teams*). Dry Run learns what a reviewing team (e.g., Legal, Security, Design, Finance) actually objects to from historical Jira review cycles, and surfaces likely objections — each backed by verified past review citations — before new work is submitted.

## Status

- **Codebase & Submission Pack Ready**: Platform Feasibility Spikes ([spikes/](./spikes/)), Core Foundation, History Ingestion, Extraction & Playbooks, Rehearsal Engine & Backtest, Native UI Kit Product UI, Agent Surface (`rovo:agent` "Dry Run Coach", 4 reusable actions, `rovo:mcp` tools, `graph:connector`), Security/Privacy/Cost Hardening, and Codegeist 2026 Submission Pack ([submission/](./submission/)).
- **Pending Live Cloud Actions**: Production Forge deployment (`forge deploy -e production` on Node.js `>=24.22.1`), incognito fresh-site install verification, Marketplace Partner Portal submission, and YouTube demo recording (tracked in [submission/CHECKLIST.md](./submission/CHECKLIST.md)).

## Architecture Diagram (100% Runs on Atlassian)

```mermaid
flowchart LR
  subgraph Jira["Jira Cloud & Rovo Surfaces (Native UI Kit & Agents)"]
    IP["Issue Panel (jira:issuePanel)"]
    PP["Workspace: Playbooks, Backtest & Wizard (jira:projectPage)"]
    AP["Dry Run Admin (jira:adminPage)"]
    RA["Dry Run Coach (rovo:agent)"]
    MCP["External Clients (rovo:mcp)"]
    RS["Rovo Search (Teamwork Graph)"]
  end

  subgraph Forge["Atlassian Forge Runtime (nodejs24.x — Zero External Egress)"]
    RES["Resolvers & Shared Agent Actions"]
    Q["Backfill Queue Consumer (900s, 15-issue batches)"]
    TR["Jira Triggers (ignoreSelf: true)"]
    GW["Single Cost-Guarded LLM Gateway ($15 Cap + Kill Switch)"]
    BM25["Deterministic Okapi BM25 Fallback ($0.00)"]
    GC["Playbook Graph Connector (graph:connector)"]
  end

  subgraph AtlassianPlatform["Atlassian Managed Services"]
    SQL["Forge SQL (MySQL, 9 Migrations — IDs & Paraphrases Only)"]
    FLLM["Forge LLMs (@forge/llm, claude-haiku-5-5)"]
    JAPI["Jira REST API (asUser display checks + read:jira-work)"]
  end

  IP --> RES
  PP --> RES
  AP --> RES
  RA --> RES
  MCP --> RES
  RES --> SQL
  RES --> JAPI
  RES --> GW
  Q --> JAPI
  Q --> SQL
  Q --> GW
  TR --> SQL
  GW -->|Under Cap| FLLM
  GW -->|Capped or Killed| BM25
  GC --> SQL
  GC --> RS
```

## Quick Start on a Fresh Jira Cloud Site (< 2 Minutes, $0.00 LLM Spend)

1. Install **Dry Run** on your Jira Cloud site using the production Forge installation link (see [submission/JUDGE_INSTALL_GUIDE.md](./submission/JUDGE_INSTALL_GUIDE.md)).
2. Open any Jira project and select **Dry Run** in the project sidebar — the **3-Step Quick Setup Wizard** opens automatically when no scopes exist.
3. Click **Load Sample Data (0 LLM Calls)** to load a realistic *Marketing → Legal Review Queue* dataset (30 issues, 19 returned cycles, 5 recurring cited categories, and a chronological 80/20 backtest) immediately.
4. Click **Run Rehearsal** inside Step 3 (or open the **Dry Run** panel on any Jira issue) to see ranked likely objections, one-line fix hints, and verified past review citations — then edit the draft and re-run to verify the warnings clear.
5. *(Optional — Live History)* Open **Jira Apps → Dry Run Admin** to configure a real Jira project/review queue scope, run a resumable backfill, inspect the spend ledger, toggle the kill switch, or adjust the `$15.00` hard cap.

## Privacy & Security Guarantees

- **100% Runs on Atlassian**: Zero external servers, zero third-party LLM SDKs, zero `permissions.external`, and zero hardcoded secrets.
- **Minimum Scopes**: Strictly `storage:app` and `read:jira-work` — Dry Run never requests write permissions and never modifies Jira issues.
- **No Raw Comments or PII Stored**: Forge SQL (`src/db/migrations.ts`) stores Jira issue keys, comment IDs, short anonymized paraphrases (`<= 300` chars), and aggregate counts only.
- **Permission-Aware Display (`asUser()`)**: Restricted Jira comments (`visibility` set) are skipped during backfill, and every citation is verified at display time as the viewing user (even on cached checks) — unauthorized citations mask to `"Restricted source"` + count only.
- **Aggregate Queue Analysis Only**: Dry Run analyzes reviewing teams/queues (e.g., *Legal Review Queue*), never individual people.
- Full details: [docs/PRIVACY.md](./docs/PRIVACY.md) and [docs/SECURITY.md](./docs/SECURITY.md).

## Cost Controls & Platform Limits

- **Single Cost-Guarded LLM Gateway** ([src/lib/llm-gateway.ts](./src/lib/llm-gateway.ts)): Every `@forge/llm` call checks the admin kill switch and default **`$15.00` hard budget cap** (valid through `2027-02-03`), logs exact tokens and USD cost to `spend_ledger`, and falls back automatically to `$0.00` deterministic Okapi BM25 matching when capped or paused.
- **Measured Unit Costs**: `$0.00` for Sample Data, cached rehearsals, and deterministic fallback; `~$0.00081` per live uncached rehearsal (`claude-haiku-5-5`); `~$0.02001` for a 36-cycle extraction + canonicalization pass.
- **Forge Platform Guardrails**: `900s` queue consumer with `15`-issue checkpointed batches (`backfill_jobs`), automatic sub-pagination when `/rest/api/3/search/jql` hits Jira's 20-item comment/changelog cap, bounded `Retry-After` HTTP 429 backoff, `25s` LLM timeouts, and `filter.ignoreSelf: true` triggers.
- Full details: [docs/COST_AND_LIMITS.md](./docs/COST_AND_LIMITS.md).

## Honest Notes on Sample Data & Backtests

- **Sample Data Is Clearly Labelled**: One-click Sample Data uses bundled synthetic fixtures ([src/data/sample-fixture.json](./src/data/sample-fixture.json)) with **0 LLM calls**, and every UI view and agent response explicitly displays **`Sample data`**.
- **Approximate Backtests Are Clearly Labelled**: Chronological 80/20 held-out backtests display **`Approximate`** whenever historical submit-time text must be reconstructed from final issue descriptions rather than field-level snapshots. Measured results are never fabricated (`60.0%` recall / `75.0%` precision / `0` false alarms on approved sample issues; `100%` recall / `100%` precision on the 30-cycle realistic benchmark at locked defaults `supportThreshold = 3, topK = 5`).
- **Preview Feature Resilience**: If `rovo:mcp` or `graph:connector` is unavailable on a tenant, core Jira surfaces continue unaffected and Admin displays a clear `"not available"` status.

## Documentation & Submission Pack

- **Codegeist 2026 Submission**: [submission/DEVPOST.md](./submission/DEVPOST.md) · [submission/DEMO_SCRIPT.md](./submission/DEMO_SCRIPT.md) · [submission/JUDGE_INSTALL_GUIDE.md](./submission/JUDGE_INSTALL_GUIDE.md) · [submission/CHECKLIST.md](./submission/CHECKLIST.md)
- **Security, Privacy, Cost & Marketplace**: [docs/PRIVACY.md](./docs/PRIVACY.md) · [docs/SECURITY.md](./docs/SECURITY.md) · [docs/COST_AND_LIMITS.md](./docs/COST_AND_LIMITS.md) · [docs/MARKETPLACE_SUBMISSION.md](./docs/MARKETPLACE_SUBMISSION.md)
- **Agent & MCP Setup**: [docs/MCP_SETUP.md](./docs/MCP_SETUP.md) · [docs/SKILL.md](./docs/SKILL.md)
- **Engineering Logs**: [SPIKES.md](./SPIKES.md) · [DECISIONS.md](./DECISIONS.md) · [BACKLOG.md](./BACKLOG.md)

## Local Development & Verification

```bash
pnpm install
pnpm run validate:manifest
pnpm run typecheck
pnpm test
```

For live Forge CLI deployment (`npx forge login`, `npx forge register`, `npx forge lint`, `npx forge deploy -e production`, `npx forge install`), use Node.js `>=24.22.1`.
