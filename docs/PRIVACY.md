# Dry Run — Privacy Policy (Plain Language)

**Last updated**: 2026-12-07  
**App**: Dry Run (*"Rehearse any review before you submit it."*)  
**Platform**: Atlassian Forge (**Runs on Atlassian** — zero external backends or third-party servers)

---

## 1. Plain-Language Summary

Dry Run helps business teams catch recurring review gaps before submitting work in Jira. It is built **100% on Atlassian Forge**:
- **No external servers or third-party APIs**: Your Jira data never leaves Atlassian's cloud infrastructure.
- **No raw comment storage**: Dry Run stores Jira issue keys, comment IDs, short anonymized paraphrases, and aggregate category counts in Forge SQL — **never full Jira comment bodies**.
- **Aggregate by review queue only**: Dry Run analyzes reviewing teams/queues (e.g., *Legal Review Queue*), **never individual reviewers or submitters**. It contains zero per-person scores, rankings, or productivity tracking.
- **Permission-aware**: Restricted Jira comments (`visibility` set) are skipped during backfill and never stored. Citations displayed in the UI or Rovo Coach are checked at display time using the viewing user's own Jira permissions (`asUser()`).

---

## 2. Data Dry Run Reads

When an administrator configures a review scope and starts a backfill (or when a user rehearses a draft), Dry Run reads:
- **Jira issue metadata & workflow changelog**: Project key, issue key, issue type, status transition timestamps, and summary/description text (processed ephemerally in memory).
- **Public Jira review comments**: Non-restricted comments posted during a returned review cycle. Comments with Jira role or group `visibility` restrictions are **immediately excluded** and counted only as an aggregate skipped total.
- **Ephemeral author comparison**: During cycle detection, the issue reporter's `accountId` is compared in memory against comment `author.accountId` solely to skip the requester's own replies. `accountId` values, display names, and email addresses are **never stored or logged**.
- **Optional linked Confluence summaries**: Remote issue link titles/summaries on the current issue (read via `asUser()`) when rehearsing a draft.

---

## 3. Data Dry Run Stores (Atlassian Forge SQL Only)

All persisted data resides exclusively inside your site's Atlassian-hosted **Forge SQL** database:

| Table | Stored Data | Raw Comments or PII? |
|---|---|---|
| `settings` | Admin budget cap, kill switch, model selection, support threshold, top-K | No |
| `scopes` | Project key, issue types, queue name, workflow status mapping | No |
| `cycles` | `issue_key`, cycle number, submitted/resolved timestamps, outcome (`returned`/`approved`/`in_review`) | No |
| `objections` | `issue_key`, `comment_id`, short anonymized paraphrase (≤ 300 chars), severity, evidence needed, prompt version | No raw comment text or names |
| `categories` | Canonical playbook category label, fix hint, aggregate cycle counts, up to 3 example citation refs (`issue_key`, `comment_id`, short paraphrase) | No raw comment text or names |
| `checks` | Cached rehearsal result keyed by `sha256` submission hash, mode, cost | No raw comment text or names |
| `backtests` | Aggregate 80/20 recall, precision, and `TP/FP/FN` counts | No |
| `backfill_jobs` | Resumable pagination token and aggregate progress counters | No |
| `spend_ledger` | Model ID, input/output token counts, estimated USD cost, status | No prompts or outputs |

---

## 4. AI Processing Disclosure

- Dry Run uses **Atlassian-hosted Forge LLMs (`@forge/llm`)** exclusively.
- No prompts, drafts, or comments are ever sent to external third-party AI APIs outside Atlassian Forge.
- Administrators can pause all Forge LLM calls instantly via the **Emergency LLM Kill Switch** or lower the **Hard Budget Cap** in **Dry Run Admin**. When paused or capped, Dry Run runs 100% deterministic BM25/keyword matching with zero AI calls.
- **Sample Data Mode** uses bundled synthetic fixtures and makes **zero** Forge LLM calls.

---

## 5. Logging & Redaction

Dry Run uses a dedicated safe structured logger (`src/lib/logger.ts`) that automatically redacts forbidden fields (`comment`, `body`, `description`, `prompt`, `messages`, `email`, `displayName`, `author`, `accountId`, `user`, `token`, `secret`, `password`, `authorization`, `cookie`) and scrubs inline email addresses and Bearer/Basic tokens before writing any log line.

---

## 6. Data Retention, Deletion & Contact

- **Scope deletion**: Administrators can delete any configured review scope in **Dry Run Admin**.
- **App uninstallation**: Uninstalling Dry Run from your Atlassian site deletes the app's Forge SQL database instance in accordance with Atlassian Forge's tenant data lifecycle.
- **Support & Privacy Requests**: Contact the Dry Run support channel listed on the Atlassian Marketplace partner profile (replace with shared partner support email before Marketplace submission).
