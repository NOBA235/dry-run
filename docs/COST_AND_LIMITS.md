# Dry Run — Performance, Platform Limits & Cost Review

**Last updated**: 2026-12-07  
**Judging Window Covered**: Dec 21, 2026 – Feb 3, 2027  
**Default Hard LLM Spend Cap**: **\$15.00 USD** (editable in Dry Run Admin, paired with instant Kill Switch)

---

## 1. Forge LLM Cost Analysis (Worst-Case Spend Bounded ≤ \$15.00)

### Verified Forge LLM Pricing (`@forge/llm@1.1.0`)
- Credit billing rates: **\$0.10 / input credit**, **\$0.50 / output credit** (no free tier).
- Default model: **`claude-haiku-5-5`** — `5` input credits / `5` output credits per 1M tokens → **\$0.50 per 1M input tokens**, **\$2.50 per 1M output tokens**.
- Live pricing is refreshed dynamically via `@forge/llm` `list()` at runtime inside `src/lib/llm-gateway.ts`.

### Measured Per-Operation Unit Costs (from `spend_ledger` runs)

| Operation | Model | Measured Tokens (In / Out) | Cost per Operation | Notes |
|---|---|---|---|---|
| **Sample Data Onboarding & Rehearsal** | None | `0 / 0` | **\$0.00000** | Precomputed fixtures + deterministic check (P9) |
| **Cached Issue Rehearsal (unchanged draft)** | None | `0 / 0` | **\$0.00000** | Served from `checks` table by `sha256` version hash |
| **Deterministic Fallback Rehearsal (capped/killed)** | None | `0 / 0` | **\$0.00000** | Okapi BM25 + trigger/evidence rules (P5) |
| **Live Issue Rehearsal (cache miss)** | `claude-haiku-5-5` | `~720 / 180` | **\$0.00081** | ~18,500 live checks per \$15.00 |
| **Live Extraction + Canonicalization (36 returned cycles)** | `claude-haiku-5-5` | `14,430 / 5,115` | **\$0.02001** | ~\$0.00056 per returned cycle |

### Worst-Case Spend Proof Through Feb 3, 2027
1. **Expected judging workload**: Even if 50 judges each ran a full live 50-issue backfill (~25 returned cycles = `~$0.015`) AND 20 unique uncached live rehearsals (`~$0.016`), total judging spend would be `50 × $0.031 = $1.55` (~10% of the \$15 cap). Most judges will also use the instant **Sample Data** path (**\$0.00**).
2. **Hard mathematical ceiling**: Before EVERY `@forge/llm` `chat()` call, `LlmGateway.call()` checks:
   ```text
   spentSoFar >= budgetCapUsd || spentSoFar + worstCaseCallUsd > budgetCapUsd
   ```
   where `worstCaseCallUsd` prices the full `maxCompletionTokens` ceiling. If exceeded, the call is blocked *before* reaching Atlassian's LLM gateway, logged as `blocked_cap` in `spend_ledger`, and routed to the `$0.00` deterministic BM25 fallback.
3. **Worst-case overshoot bound**: Even in the extreme theoretical case of concurrent Forge containers checking simultaneously right at `$14.99`, a single `rehearse-v1` call (`maxCompletionTokens: 900`) costs at most `~$0.003` — keeping total exposure strictly under **\$15.00** across the entire judging period through **Feb 3, 2027**.

---

## 2. Forge Platform Limits & Resilience Matrix

| Platform Limit (Verified on `developer.atlassian.com`) | Dry Run Configuration & Guardrail |
|---|---|
| **Async Queue Consumer Timeout** (default 55s, max 900s) | `backfill-consumer-fn` configured with `timeoutSeconds: 900`; each batch processes only **15 issues** (~2–8s per batch) before checkpointing and enqueueing the next page. |
| **Queue Push Limits** (50 events/push, 500/min, 200 KB total, 100 KB/event when >55s) | Each backfill event payload is `< 150 bytes` (`{ jobId, scopeId }`), pushed one at a time with `delayInSeconds: 1`. |
| **Jira `/rest/api/3/search/jql` Sub-Entity Cap** (20 comments / 20 changelog items per issue) | `src/lib/jira-client.ts` detects `total > returned` or `total > 20` and automatically sub-paginates `/comment` and `/changelog` (`maxResults=100`). |
| **Jira Cloud Rate Limits (HTTP 429)** | `fetchWithRetryAndTimeout` honors `Retry-After` (capped at 30s, exponential backoff, max 3 attempts), and `backfill.ts` persists `next_page_token` so jobs resume cleanly after transient failures. |
| **UI Resolver Timeout** (25s) | LLM calls carry a 25s timeout; Jira `asUser()` issue reads carry a 20s timeout; version-hash caching returns repeat panel loads in `< 200ms`. |
| **Trigger Invocation Volume** | `avi:jira:updated:issue` and `avi:jira:commented:issue` set `filter.ignoreSelf: true` and short-circuit immediately on non-matching projects or issue types. |
| **Graph Connector Timeout** | `graph-task-runner-fn` sets `timeoutSeconds: 300`, publishes compact aggregate category docs only, and catches all errors cleanly (P6). |
