# Architecture & Engineering Decisions

Decisions are recorded chronologically with context, evidence, and trade-offs.

---

## DEC-001: Forge Node.js Runtime — `nodejs24.x`
- **Date**: 2026-12-01 (Feasibility Validation)
- **Decision**: Target `nodejs24.x` in `manifest.yml` (`app.runtime.name: nodejs24.x`).
- **Evidence**: Verified on `developer.atlassian.com` that `nodejs24.x` is Atlassian's recommended native Node runtime (`nodejs22.x` also supported; `nodejs20.x` reached EOL April 30, 2026). Matches local Node `v24.20.0`.

## DEC-002: Submit-Time Surface — Primary `jira:issuePanel`, Optional Fallback `avi:jira:updated:issue` Trigger
- **Date**: 2026-12-01 (Spike S2)
- **Decision**:
  - **Primary**: `jira:issuePanel` with an explicit "Run Dry Run" action and rich cited objection cards.
  - **Optional fallback**: `avi:jira:updated:issue` trigger with manifest `filter.expression` + `filter.ignoreSelf: true` to post an ADF summary comment when an issue enters the review status.
  - **Not primary**: `jira:workflowValidator` (skipped or strictly opt-in).
- **Rationale**: `jira:workflowValidator` only works on company-managed projects, can only return a plain-text `errorMessage` (no rich cards/links/citations), and hard-blocking transitions conflicts with Principle P8 ("helps submitters, does not replace reviewers"). `avi:jira:updated:issue` has up to a 3-minute async delivery delay, making it unsuitable for synchronous pre-submit feedback, though useful as a post-transition nudge.

## DEC-003: Jira Backfill Endpoint & Sub-Entity Pagination
- **Date**: 2026-12-01 (Spike S3)
- **Decision**: Use `POST /rest/api/3/search/jql` with sequential `nextPageToken` cursor pagination (no `startAt`). Whenever an issue reports `comments.total > 20` or `changelog.total > 20`, fetch remaining items via dedicated `GET /rest/api/3/issue/{key}/comment` and `GET /rest/api/3/issue/{key}/changelog` endpoints. Configure async queue consumer with `timeoutSeconds: 900` and batch size 10–20 issues per queue event.
- **Evidence**: Verified on `developer.atlassian.com` that `/rest/api/3/search/jql` caps expanded comments and changelog items at 20 per issue, and `@forge/events` v3 allows up to 50 events/push (200 KB total, 100 KB per event when `timeoutSeconds > 55`) and 500 events/min.

## DEC-004: Teamwork Graph — Keep `graph:connector`, Drop Teamwork Graph API Reads (`requestTeamworkGraph`)
- **Date**: 2026-12-01 (Spikes S6 & S7)
- **Decision**: Publish playbook entries via `graph:connector` (`@forge/teamwork-graph` `setObjects` with `atlassian:document`) and **do not** include Teamwork Graph API reads (`requestTeamworkGraph`) in the main Dry Run app.
- **Evidence**: Atlassian developer documentation explicitly states that `graph:connector` (write/ingest) and Teamwork Graph API (`requestTeamworkGraph` reads) are **mutually exclusive within a single Forge app**. Dry Run already reads Jira issues/comments and linked Confluence pages directly via `@forge/api` (`asUser()`), so Teamwork Graph reads are unnecessary while `graph:connector` surfaces playbooks directly in Rovo Search/Chat.

## DEC-005: UI Kit Only (No Custom UI Needed for Backtest)
- **Date**: 2026-12-01 (Spike S8)
- **Decision**: Build all UI surfaces — including the Backtest visualization — in pure Forge UI Kit (`@forge/react` v12.6.0).
- **Rationale**: Verified exported components from `@forge/react` (confirmed by S8 audit script), including `DynamicTable`, `Lozenge`, `ProgressBar`, `ProgressTracker`, `Modal` stack, `SectionMessage`, `EmptyState`, `Tabs`, `Badge`, and 7 native chart components (`BarChart`, `HorizontalBarChart`, `StackBarChart`, `HorizontalStackBarChart`, `LineChart`, `PieChart`, `DonutChart`). Avoiding Custom UI keeps bundle size small, preserves native ADS styling and dark mode, and eliminates static asset build complexity.

## DEC-006: Forge LLM Model Selection Baseline
- **Date**: 2026-12-01 (Spike S1)
- **Decision**: Default candidate model is `claude-haiku-5-5` (5 input / 5 output credits per 1M tokens → $0.50/1M input, $2.50/1M output — half the cost of `claude-haiku-4-5-20251001` at $1/$5). Query `@forge/llm`'s `list()` dynamically at runtime to confirm active model IDs and credit rates; escalate to Sonnet (`claude-sonnet-4-6` / `claude-sonnet-5-5`) only if extraction evaluation shows clustering needs it.
- **Pending**: Live Haiku vs Sonnet JSON validity & citation accuracy benchmark once Forge CLI is logged into the dev site.

## DEC-007: Forge SQL Engine, Idempotent Migrations & Repository Boundary
- **Date**: 2026-12-03 (Foundation)
- **Decision**: Use Forge SQL (`modules.sql` with `engine: mysql` and `storage:app` scope) with 8 idempotent `CREATE TABLE IF NOT EXISTS` migrations executed via `@forge/sql` `migrationRunner` on `avi:forge:installed:app` / `avi:forge:upgraded:app` and lazily via `ensureMigrationsRun()`. Inject a thin `SqlExecutor` interface into all typed repositories (`src/db/repositories.ts`).
- **Rationale**: Keeps handlers thin, enforces parameterized queries (`?` bindings), prevents missing-table errors on clean judge installs, and allows deterministic Vitest testing of repository and gateway logic without live cloud dependencies.

## DEC-008: Cycle Attribution Grace Window & Resumable Backfill Checkpoints
- **Date**: 2026-12-03 (History Ingestion)
- **Decision**:
  - Attribute eligible non-restricted, non-requester comments within `[submittedAt, min(resolvedAt + 5m, nextSubmittedAt)]` to at most one returned cycle so reviewer comments posted right after clicking a Return transition are not lost and multi-bounce issues never double-count comments.
  - Persist backfill progress (`next_page_token`, counters, `attempt_count`, `status`) in `backfill_jobs` (migration `v009`) after each 15-issue batch before enqueueing the next batch, with automatic retry up to 3 attempts and manual Resume in Admin UI.
- **Rationale**: Guarantees idempotent re-runs (`UNIQUE (scope_id, issue_key, cycle_number)`), clean mid-run failure recovery, and strict exclusion of restricted comments (`visibility` set) before storage or logging.

## DEC-009: Two-Pass Extraction & Canonicalization with Anti-Invention Guards
- **Date**: 2026-12-05 (Extraction & Playbooks)
- **Decision**:
  - Version prompts explicitly (`extract-v1`, `canon-v1`) and store `prompt_version` on every persisted objection.
  - Pass 1 (`src/lib/extraction.ts`): enforce strict JSON schema + P1 `comment_id` membership check, perform at most 1 repair retry on invalid output, then skip and log safely; fall back to deterministic rule extraction (with real `comment_id`s) when `LlmGateway` blocks on budget cap or kill switch.
  - Pass 2 (`src/lib/playbook.ts`): validate that every LLM canonical category maps to >= 1 real extracted raw category (dropping invented categories), preserve up to 3 distinct verified citations per category, and provide synonym-normalized Jaccard clustering (`canonicalizeDeterministic`) as a zero-LLM fallback.
- **Rationale**: Prevents hallucinated warnings (P1), prevents runaway LLM spend on malformed model responses (P5), and keeps playbook quality measurable via the synthetic ground-truth harness (`src/lib/eval-harness.ts`).

## DEC-010: Rehearsal Thresholds (`supportThreshold = 3`, `topK = 5`), Display-Time P2 Masking & BM25 Fallback
- **Date**: 2026-12-05 (Rehearsal Engine & Backtest)
- **Decision**:
  - Lock default rehearsal thresholds at `supportThreshold = 3` (minimum distinct returned cycles) and `topK = 5` categories per check, editable in Admin settings.
  - Cache rehearsal results in `checks` keyed by `sha256(scopeId, playbookFingerprint, summary, description, linkedConfluenceText, supportThreshold, topK, promptVersion)` and ALWAYS apply `asUser()` display-time citation visibility masking even on cache hits (P2).
  - Run Okapi BM25 + trigger/evidence deterministic matching whenever `LlmGateway` blocks (budget cap / kill switch) or errors, or in zero-LLM sample mode.
- **Evidence**: Chronological 80/20 grid tuning (`supportThreshold ∈ {2,3,4} × topK ∈ {3,5,7}`) showed `topK = 3` drops recall from `1.000` to `0.727` (3 missed flags), while `topK = 5` with `supportThreshold = 3` preserves full recall (`1.000` on the 30-cycle realistic dataset; `0.600` recall / `0.750` precision / `0` false alarms on approved issues on Sample data) while keeping live `claude-haiku-5-5` rehearsal cost around `$0.00081` per check.

## DEC-011: Product UI Architecture — Native UI Kit Surfaces & Empty-Site 3-Step Wizard
- **Date**: 2026-12-07 (Product UI)
- **Decision**:
  - Expose three native UI Kit (`@forge/react@12.6.0`) surfaces in `manifest.yml`: `jira:issuePanel` (`src/frontend/issue-panel.tsx`), `jira:projectPage` (`src/frontend/workspace.tsx` combining Playbooks `HorizontalBarChart` + `DynamicTable` + citation `Modal`, Backtest `BarChart` + plain explanation, and 3-step `ProgressTracker` onboarding wizard), and `jira:adminPage` (`src/frontend/admin.tsx`).
  - Auto-select the Quick Setup Wizard tab when a site has zero configured scopes, offering one-click zero-LLM sample data and an interactive before/after draft rehearsal right inside Step 3.
  - Enforce accessibility labels and calm P8 copy via automated unit tests (`src/lib/__tests__/ui-state.test.ts`).
- **Rationale**: Keeps the entire frontend 100% native UI Kit with ADS tokens (no Custom UI build overhead), guarantees judges reach a populated playbook and working rehearsal in under two minutes with zero LLM spend (P9), and prevents regressions in copy tone or keyboard/label accessibility.

## DEC-012: Unified Agent Actions Shared Across Rovo Agent, `rovo:mcp`, and `graph:connector` (Feature Freeze)
- **Date**: 2026-12-07 (Agent Surface)
- **Decision**:
  - Implement all four agent capabilities (`get-playbook`, `rehearse-issue`, `explain-objection`, `list-top-returns`) once in `src/lib/agent-actions.ts` and expose the exact same four `action` modules to both `rovo:agent` ("Dry Run Coach") and `rovo:mcp` (`tools:` property verified against `@forge/manifest@13.9.1`).
  - Publish aggregate playbook categories (only those with verified citations, project-scoped permissions, zero raw comment text) via `graph:connector` (`@forge/teamwork-graph`), lazily imported and wrapped with P6 `"not_available"` graceful degradation.
  - Omit Teamwork Graph API reads (`requestTeamworkGraph`) per DEC-004 mutual-exclusion rule.
- **Rationale**: Eliminates duplicated business logic across Jira UI, Rovo Chat, and external MCP clients, preserves strict P1/P2/P5/P6 invariants everywhere, and marks the planned feature freeze prior to release hardening and submission.

## DEC-013: Least-Privilege Scope Freeze, Automated P1–P9 Hardening Audit & `$15.00` Spend Ceiling Verification
- **Date**: 2026-12-07 (Release Hardening & Marketplace Prep)
- **Decision**:
  - Freeze `manifest.yml` scopes strictly to `['storage:app', 'read:jira-work']` with zero `permissions.external` egress and zero write scopes (`write:jira-work` omitted).
  - Lock automated security, privacy, zero-egress, zero-secrets, parameterized-SQL, single-gateway (`@forge/llm` isolated to `src/lib/llm-gateway.ts`), and worst-case `$15.00` burst spend cap assertions in `src/lib/__tests__/hardening-audit.test.ts`.
  - Publish plain-language `docs/PRIVACY.md`, `docs/SECURITY.md`, `docs/COST_AND_LIMITS.md`, and `docs/MARKETPLACE_SUBMISSION.md` aligned with Runs on Atlassian and Free Marketplace listing requirements.
- **Rationale**: Prevents accidental scope creep, external egress regressions, or cost overruns during judging through `2027-02-03`, while keeping live Partner Portal verification, production deployment, and clean-site install tracked explicitly as pending user prerequisites.

## DEC-014: Codegeist 2026 Submission Pack Structure & Honest Live-Link Placeholders
- **Date**: 2026-12-07 (Submission Pack)
- **Decision**:
  - Consolidate all Codegeist 2026 submission materials under `submission/` (`DEVPOST.md`, `DEMO_SCRIPT.md`, `JUDGE_INSTALL_GUIDE.md`, `CHECKLIST.md`) and upgrade root `README.md` with a Mermaid architecture diagram, privacy/limits summaries, and honest notes on sample data and approximate backtests.
  - Extend `src/lib/__tests__/hardening-audit.test.ts` to verify all `submission/*.md` files for presence, secret hygiene, and P3/P8 copy compliance, while keeping live external URLs (production install link, YouTube public video, Marketplace/AMKT review link, Devpost URL) as explicit `<INSERT_...>` placeholders tracked as `PENDING` until Noba completes live deployment and recording.
- **Rationale**: Ensures every written artifact is review-ready and consistent with verified measurements without fabricating any live deployment or submission URLs.






