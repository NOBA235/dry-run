# Dry Run — Security Architecture (Plain Language)

**Last updated**: 2026-12-07  
**Hosting Model**: 100% **Runs on Atlassian** (Atlassian Forge native Node.js 24 runtime, Forge SQL, Forge Queues, Forge LLMs)

---

## 1. Runs on Atlassian — Zero External Egress

Dry Run is designed with zero external infrastructure:
- **No external network permissions**: `manifest.yml` declares **no** `permissions.external` entries (`fetch`, `client`, `images`, `scripts`, `styles`, or `frames`).
- **No remote backend or external database**: All storage runs inside Atlassian-managed **Forge SQL** (`storage:app`).
- **No third-party LLM SDKs or API keys**: All AI calls use Atlassian's built-in `@forge/llm` module; zero secrets or third-party credentials exist in the codebase or environment.

---

## 2. Least-Privilege Manifest Scopes

Dry Run requests strictly **two** Forge permission scopes — the minimum required to operate:

| Scope | Justification |
|---|---|
| `storage:app` | Required by Forge SQL (`modules.sql`) to store review scopes, aggregate playbook categories, cached rehearsal checks, backtest runs, backfill checkpoints, and the LLM spend ledger inside Atlassian-managed tenant storage. |
| `read:jira-work` | Required to read Jira issue fields, changelogs, and non-restricted comments for configured review scopes, and to verify citation issue visibility as the viewing user (`asUser()`). Dry Run **never requests `write:jira-work`** — it does not modify or delete Jira issues or comments. |

---

## 3. Permission Enforcement & Data Isolation

1. **Restricted comments excluded at ingestion**: During history backfill and incremental sync (`src/lib/cycles.ts`), any Jira comment carrying a `visibility` restriction (role or group) is immediately skipped and never stored or passed to Forge LLMs.
2. **Display-time `asUser()` citation checks**: Whenever rehearsal results or agent actions return past review citations on live scopes, Dry Run verifies issue visibility via `api.asUser().requestJira(...)` **at display time — including on cached checks** (`applyCitationVisibility` in `src/lib/rehearsal.ts`).
   - If the viewing user cannot view a cited issue (or if the permission check fails — fail-closed design), that citation is masked to `"Restricted source"` plus the count only. Issue key, comment ID, and paraphrase are stripped before leaving the resolver.
3. **Teamwork Graph connector scoping**: `graph:connector` publishes only aggregate playbook categories (zero raw comments, zero PII) with `PROJECT_USERS` access control scoping and graceful `"not available"` degradation if Org Admin setup is not enabled.

---

## 4. Injection, Prompt & Logging Controls

- **Parameterized SQL only**: Every Forge SQL statement in `src/db/repositories.ts` uses prepared statements (`sql.prepare(query).bindParams(...)` with `?` placeholders) — zero string concatenation of user input into SQL queries.
- **Safe JQL construction**: Project keys are strictly validated against `/^[A-Z][A-Z0-9_]{1,19}$/` before persistence, and issue type literals are double-quote escaped (`src/lib/backfill.ts`).
- **Hallucination / prompt-injection defense (P1)**:
  - Pass 1 extraction (`src/lib/extraction.ts`) strictly parses JSON and drops any item whose `comment_id` does not exist in the exact input comment set.
  - Pass 2 canonicalization (`src/lib/playbook.ts`) drops any invented canonical category that does not map to real extracted raw categories.
  - Rehearsal (`src/lib/rehearsal.ts`) drops any unknown category slug and never surfaces a warning without verified citations.
- **Redacting logger**: `src/lib/logger.ts` strips comment content, prompts, PII keys, inline emails, and auth credentials from every structured log entry.

---

## 5. Availability, Timeouts & Cost-Denial Protection

- **Single Cost-Guarded LLM Gateway**: `src/lib/llm-gateway.ts` is the sole runtime caller of `@forge/llm`. Every request checks the admin **kill switch** and **hard USD cap** (`$15.00` default through `2027-02-03`) *before* invoking `chat()`, logs token usage to `spend_ledger`, and falls back cleanly to zero-cost deterministic BM25/keyword matching when capped or killed.
- **Hard timeouts on every call**: Forge LLM calls time out after `25s`; Jira REST requests time out after `20s` with bounded `Retry-After` backoff (capped at `30s`, max 3 attempts).
- **Idempotent & resumable background jobs**: Queue backfill batches (`15` issues/batch, `timeoutSeconds: 900`) persist `next_page_token` checkpoints and upsert cycles on a unique key so retries never create duplicates or runaway loops.
- **Self-event loop protection**: Jira event triggers (`avi:jira:updated:issue`, `avi:jira:commented:issue`) declare `filter.ignoreSelf: true`.
