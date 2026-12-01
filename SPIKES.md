# Platform Feasibility Spikes (`SPIKES.md`)

**Date**: 2026-12-01  
**Branch**: `main`  
**Local Environment Verified**:
- `git 2.55.0.windows.5`, `node v24.20.0`, `npm 11.19.0`, `pnpm 9.15.0`
- Installed Forge SDKs in `/spikes`: `@forge/cli@16.0.0`, `@forge/manifest@13.9.1`, `@forge/llm@1.1.0`, `@forge/sql@4.0.11`, `@forge/events@3.0.11`, `@forge/api@8.5.1`, `@forge/react@12.6.0`, `@forge/bridge@7.4.0`, `@forge/resolver@2.0.2`, `@forge/teamwork-graph@5.4.1`
- **Local Blockers Discovered**:
  1. `@forge/cli@16.0.0` hard-fails on Node `v24.20.0` (`Error: Unsupported Node.js version. The CLI requires Node.js ^22.23.4 || ^24.22.1 || >=26.12.1`).
  2. No Forge CLI authentication (`~/.forge`, `%APPDATA%\forge`, `FORGE_EMAIL`, `FORGE_API_TOKEN`) or Jira Cloud dev site is configured yet.

Spikes requiring live Atlassian Cloud execution are marked **PARTIAL** until deployed and verified on a dev site.

---

## Summary Table

| Spike | Area | Result | Local Verification | Cloud Verification | Decision / Fallback |
|---|---|---|---|---|---|
| **S1** | Forge LLMs (`@forge/llm`) | **PARTIAL** | Manifest PASS, `tsc` PASS, Vitest PASS, `.d.ts` + pricing verified | Pending dev site + Node `>=24.22.1` | Default `claude-haiku-5-5` ($0.50/$2.50 per 1M); use `usage.input_tokens`/`output_tokens` and runtime `list()` pricing (DEC-006) |
| **S2** | Submit-time hook | **PARTIAL** | Manifest PASS, `tsc` PASS, Vitest PASS, docs compared | Pending dev site UI/trigger run | Primary: `jira:issuePanel`; Optional fallback: `avi:jira:updated:issue` with `filter.ignoreSelf: true`; Skip validator as primary (DEC-002) |
| **S3** | Backfill queue consumer | **PARTIAL** | Manifest PASS, `tsc` PASS, Vitest PASS, limits verified | Pending 50-issue live timing run | Use `POST /rest/api/3/search/jql` + `nextPageToken`, batch 15, `timeoutSeconds: 900`, sub-paginate comments/changelog when `total > 20` (DEC-003) |
| **S4** | Rovo agent (`rovo:agent`) | **PARTIAL** | Manifest PASS, `tsc` PASS, Vitest PASS | Pending Rovo Chat live call | Keep `rovo:agent` + `action` (`GET`); enforce citations & refusal in prompt + handler |
| **S5** | `rovo:mcp` (Preview) | **PARTIAL** | Manifest PASS, `tsc` PASS, Vitest PASS, admin steps verified | Pending Admin toggle + external MCP client call | Keep as optional Preview surface with P6 `"MCP not enabled"` admin state |
| **S6** | `graph:connector` | **PARTIAL** | Manifest PASS, `tsc` PASS, SDK `.d.ts` verified | Pending Org Admin install + Rovo Search check | Keep `graph:connector` with `onConnectionChange` + `setObjects` (requires Org Admin install) |
| **S7** | Teamwork Graph API read | **PARTIAL (DROPPED)** | Manifest PASS, `tsc` PASS, docs verified | Not needed — dropped per mutual exclusion | **Drop** from main app: mutually exclusive with `graph:connector` (DEC-004); use `@forge/api asUser()` instead |
| **S8** | UI Kit (`@forge/react`) | **PASS** | 106 `.d.ts` exports audited, 7 native charts verified | N/A (package-level audit) | Build 100% in UI Kit — no Custom UI needed for Backtest (DEC-005) |
| **S9** | Marketplace listing | **PASS** | Official requirements + timeline documented | N/A (research only) | Start Partner verification early; submit during release hardening for review-ticket link |
| **S10** | Seeding & sample fixture | **PARTIAL** | 30-issue dry-run PASS, `sample-fixture.json` generated, Vitest PASS | Pending `--live` run against dev Jira project | Precomputed zero-LLM fixture format locked (`schemaVersion: "1.0"`, `isSampleData: true`) |

---

## Detailed Spike Findings & Evidence

### S1 — Forge LLMs (`spikes/s1-forge-llm/`) — **PARTIAL**
- **Docs & SDK Evidence**:
  - Verified on `developer.atlassian.com`: `modules.llm` with `model: [claude]`; zero free quota (billed to developer).
  - Verified billing math: Input credits = `$0.10/credit`, Output credits = `$0.50/credit`.
    - `claude-haiku-5-5`: 5 / 5 credits per 1M tokens → **`$0.50` input / `$2.50` output per 1M tokens** (half the planning cost of `claude-haiku-4-5-20251001` at 10 / 10 = `$1.00 / $5.00`).
    - `claude-sonnet-4-5-20250929` is deprecated (30 / 30 = `$3.00 / $15.00`); active Sonnet IDs include `claude-sonnet-4-6`, `claude-sonnet-5`, `claude-sonnet-5-5`.
  - **Critical `.d.ts` discovery (`@forge/llm@1.1.0`)**: `Usage` returns `input_tokens` and `output_tokens` (NOT `prompt_tokens` / `completion_tokens` as shown in older doc snippets). `list()` returns live `ModelDetails.pricing` (`inputCreditsPerMillionTokens`, `outputCreditsPerMillionTokens`). `chat()` supports `tools` and `tool_choice`.
- **Local Test Evidence**:
  - `node validate-manifests.mjs` → `PASS s1-forge-llm/manifest.yml`
  - `pnpm run typecheck` → 0 errors
  - `pnpm test` → Spend meter math (`$2.25` for 2M/0.5M Haiku 5.5, `$6.00` for 1M/1M Haiku 4.5), cap & kill-switch refusal, and P1 citation filter (drops hallucinated `comment_id`) all PASS.
- **Remaining for Live PASS**: Upgrade Node to `>=24.22.1`, run `forge login`, deploy `s1-forge-llm`, click **Run 20-Comment Benchmark** in Jira Admin to record real Haiku vs Sonnet JSON-validity, citation accuracy, latency, and billed tokens.

### S2 — Submit-Time Hook (`spikes/s2-submit-hook/`) — **PARTIAL**
- **Comparison Matrix (verified on `developer.atlassian.com` + `@forge/manifest@13.9.1`)**:
  - **(a) `jira:workflowValidator`**: Synchronous transition gate. **Limitations**: company-managed projects only; can only display a single plain-text `errorMessage` (no rich objection cards, counts, or clickable citation links); hard-blocking conflicts with P8.
  - **(b) `jira:issuePanel` (PRIMARY)**: Works in company- and team-managed Jira Cloud (new issue view). Renders full UI Kit cards with counts, fix hints, `"restricted source"` notices, and clickable citations via `asUser()`. Note: Forge panels do not support Connect-style `contentPresentConditions`; admins pin/show via issue layout.
  - **(c) `avi:jira:updated:issue` trigger (OPTIONAL FALLBACK)**: Asynchronous delivery with up to **3-minute delay**; every matched event counts as a billable invocation. **Schema catch**: `ignoreSelf: true` must be nested under `filter:` (`ProductEventsFilter`), alongside `filter.expression`, to prevent runaway invocations.
- **Local Test Evidence**: `PASS s2-submit-hook/manifest.yml`, `tsc` 0 errors, validator unit test PASS.
- **Decision (DEC-002)**: Primary = `jira:issuePanel`; Optional fallback = filtered `avi:jira:updated:issue` posting an ADF summary comment; Workflow validator deferred to `BACKLOG.md`.

### S3 — Backfill Queue Consumer (`spikes/s3-backfill/`) — **PARTIAL**
- **Verified Platform Limits (`developer.atlassian.com` + `@forge/events@3.0.11`)**:
  - Queue consumer timeout: default **55s**, configurable up to **`timeoutSeconds: 900` (15 minutes)**.
  - Push limits: max **50 events/push**, **500 events/min/installation**, **200 KB** combined batch payload, **100 KB** per individual event when `timeoutSeconds > 55`, max **1,000** cyclic/cascading pushes.
  - Jira Search API: Must use `POST /rest/api/3/search/jql` with sequential `nextPageToken` cursor pagination (legacy `/rest/api/3/search` deprecated). Expanded `comment` and `changelog` are **capped at 20 items per issue** — consumer automatically falls back to `/rest/api/3/issue/{key}/comment` and `/changelog` when `total > 20`.
  - Safe batch size chosen: **15 issues per queue event** with `delayInSeconds: 1` between pages and `Retry-After` backoff (capped at 30s). Restricted comments (`comment.visibility`) are skipped at ingestion (P2).
- **Local Test Evidence**: `PASS s3-backfill/manifest.yml`, `tsc` 0 errors, sub-pagination & backoff unit tests PASS.
- **Remaining for Live PASS**: Run consumer against 50 seeded Jira issues on dev site and record elapsed ms + any 429 retries.

### S4 — Rovo Agent (`spikes/s4-rovo-agent/`) — **PARTIAL**
- **Evidence**: Verified `rovo:agent` + `action` (`actionVerb: GET`, typed `inputs`). `PASS s4-rovo-agent/manifest.yml`, `tsc` 0 errors, handler unit tests PASS (returns cited categories for Legal; refuses unknown queue).
- **Remaining for Live PASS**: Deploy and ask `"What does Legal usually send back?"` in Rovo Chat on dev site.

### S5 — `rovo:mcp` (`spikes/s5-rovo-mcp/`) — **PARTIAL**
- **Evidence**:
  - Lifecycle: **Preview**. At most **one** `rovo:mcp` module per app.
  - **Schema catch (`@forge/manifest@13.9.1`)**: `rovo:mcp` requires `tools:` (NOT `actions:`), and `app.rovo` is currently rejected by `@forge/manifest@13.9.1` schema validation (documented in `spikes/s5-rovo-mcp/README.md` to re-check on live deploy).
  - Admin enablement steps verified: disabled by default → Atlassian Admin → Apps → Sites → Connected apps → select app → toggle Tools ON → connect MCP client to `https://mcp.atlassian.com/forge/<appId>` via OAuth 2.1.
  - `PASS s5-rovo-mcp/manifest.yml`, `tsc` 0 errors, hello tool unit test PASS.
- **Fallback (P6)**: Feature-detect / document admin enablement; never block core Jira UI or Rovo Agent flows.

### S6 — `graph:connector` (`spikes/s6-graph-connector/`) — **PARTIAL**
- **Evidence**:
  - Verified `@forge/teamwork-graph@5.4.1` exports (`graph.setObjects`, `scheduleOrUpdateTask`, `scheduleChildTask`, `updateTaskStatus`).
  - **Schema catch (`@forge/manifest@13.9.1`)**: `graph:connector.datasource` requires `onConnectionChange: { function: ... }` in addition to `validateConnection`.
  - Installation requires **Organization Admin** permissions; prohibited data policies (no emails/HRIS/health/financial/GDPR special categories) align naturally with Dry Run's aggregate-only playbooks.
  - `PASS s6-graph-connector/manifest.yml`, `tsc` 0 errors.
- **Remaining for Live PASS**: Deploy on dev site with Org Admin, publish 1 playbook document, confirm discovery in Rovo Search.

### S7 — Teamwork Graph API Read (`spikes/s7-teamwork-graph/`) — **PARTIAL → DROPPED (DEC-004)**
- **Evidence**:
  - Lifecycle: **Preview** (transitioned from EAP). Raw arbitrary Cypher is blocked for new apps (curated/persisted queries required). Requires granular scopes (`read:graph:issue:jira`, etc.) and Org Admin install.
  - **CRITICAL FINDING**: Official Atlassian docs state an app can **either** provide a `graph:connector` **or** query the Teamwork Graph API, **never both in the same app**.
  - `PASS s7-teamwork-graph/manifest.yml`, `tsc` 0 errors.
- **Decision (DEC-004)**: **Drop** Teamwork Graph API reads from the main Dry Run app. Keep `graph:connector` (S6) for publishing playbooks to Rovo Search & Teamwork Graph bonus prize; read Jira/Confluence directly via `@forge/api asUser()`.

### S8 — UI Kit (`spikes/s8-uikit/`) — **PASS**
- **Evidence**: Executed `pnpm run audit:uikit` against installed `@forge/react@12.6.0` `.d.ts` files (`106` verified exported symbols):
  - Tables & Pagination: `DynamicTable`, `Pagination` — **PASS**
  - Status & Badges: `Lozenge`, `Badge`, `Tag`, `TagGroup` — **PASS**
  - Progress & Wizard: `ProgressBar`, `ProgressTracker`, `Spinner` — **PASS**
  - Modals & Overlays: `Modal`, `ModalTransition`, `ModalHeader`, `ModalTitle`, `ModalBody`, `ModalFooter`, `Tooltip`, `Popup` — **PASS**
  - Feedback & Empty States: `SectionMessage`, `EmptyState`, `HelperMessage`, `ErrorMessage` — **PASS**
  - **Native Charts (7 verified)**: `BarChart`, `HorizontalBarChart`, `StackBarChart`, `HorizontalStackBarChart`, `LineChart`, `PieChart`, `DonutChart` — **PASS** (Note: `SingleValueChart` is NOT exported by `@forge/react@12.6.0`; KPI cards can use `Box`/`Stack`/`Heading`/`Lozenge`).
- **Decision (DEC-005)**: Build 100% in UI Kit (including the Backtest view); no Custom UI required.

### S9 — Marketplace (`spikes/s9-marketplace-checklist.md`) — **PASS**
- **Evidence**: Documented complete 5-stage checklist in `spikes/s9-marketplace-checklist.md`. Key findings:
  - Review kickoff takes **5–10 business days**; Marketplace **Partner verification** blocks review if incomplete.
  - Codegeist "submitted for listing" accepts a **Marketplace review-ticket link** (does not require approval before Dec 21).
  - Required assets: generic support email + SLA page, Privacy Policy & EULA URLs, per-scope justifications in Privacy & Security tab, clean-site install test, Free listing avoids paid-app test billing.
- **Action**: Start Partner verification early, tracked in `BACKLOG.md`.

### S10 — Seeding & Sample Mode Fixture (`spikes/s10-seeding/`) — **PARTIAL**
- **Evidence**:
  - `pnpm run seed:dry-run` → Generated **30 realistic issues** (`19` returned then approved, `8` approved first try, `3` currently in review), 100% queue-attributed (`Legal Review Queue`, zero per-person scores).
  - Generated `spikes/s10-seeding/sample-fixture.json` (`schemaVersion: "1.0"`, `isSampleData: true`, `label: "Sample data"`): 5 playbook categories (each with 3 verified `issueKey` + `commentId` citations), honest chronological 80/20 backtest (`21` learn / `6` test → `recall=0.8`, `precision=0.5`, `TP=4, FP=4, FN=1`), and 3 zero-LLM precomputed sample rehearsals (`llmCallsUsed: 0`).
  - Vitest assertions PASS.
- **Remaining for Live PASS**: Run `npx tsx s10-seeding/seed-jira.ts --live` with dev-site Jira credentials to populate a test project for S3 live benchmarking.
