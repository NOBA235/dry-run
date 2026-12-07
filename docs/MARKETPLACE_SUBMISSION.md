# Atlassian Marketplace Submission Kit (S9 Checklist Execution)

**Goal**: Submit **Dry Run** as a **Free** Forge app on the Atlassian Marketplace to obtain a valid Marketplace listing or review-ticket URL (AMKT) for Codegeist 2026.

---

## 1. Pre-Filled Marketplace Listing Copy

- **App Name**: `Dry Run`
- **Tagline**: `Rehearse any review before you submit it.`
- **Pricing Model**: `Free` (eliminates paid-app test-instance billing traps and licensing API overhead)
- **Category**: `Workflow` / `Project Management` / `Apps for Business Teams`
- **Long Description**:
  > Teams lose days when campaign briefs, security reviews, and approvals bounce back repeatedly for the same preventable reasons. Generic checklists guess what might matter; **Dry Run** learns what *your* reviewing team actually objects to from your own Jira review history.
  >
  > - **Evidence-backed pre-submit checks**: Open the Dry Run panel on any Jira issue to see likely objections ranked by frequency (*"Returned in 9 of 19 similar requests"*), a one-line fix hint, and verified past review citations (`issue key` + `comment ID`). No citation, no warning.
  > - **Playbooks & honest backtests**: Explore each reviewing queue's recurring objections in native Atlassian UI Kit charts and verify Dry Run's chronological 80/20 held-out recall and precision.
  > - **Rovo Coach, MCP & Teamwork Graph**: Ask *"What does Legal usually send back?"* in Rovo Chat, rehearse drafts from external MCP clients (`rovo:mcp`), and discover team playbooks in Rovo Search (`graph:connector`).
  > - **Privacy & Runs on Atlassian**: 100% Forge (Forge SQL, Forge Queues, Forge LLMs) with zero external backends, zero raw comment storage, aggregate queue-only analysis (never per-person scoring), display-time `asUser()` permission checks, and a built-in LLM budget cap & kill switch.
  > - **Try in under 2 minutes**: One-click **Load Sample Data (0 LLM Calls)** populates a realistic Marketing → Legal playbook, backtest, and interactive rehearsal immediately on an empty site.

---

## 2. Privacy & Security Tab Copy (Ready to Paste)

- **Hosting / Data Flow**: 100% Runs on Atlassian (Forge native Node.js 24, Forge SQL, Forge Queues, Forge LLMs). Zero external egress or third-party servers.
- **Privacy Policy URL**: `https://github.com/NOBA235/dry-run/blob/main/docs/PRIVACY.md`
- **Security Documentation URL**: `https://github.com/NOBA235/dry-run/blob/main/docs/SECURITY.md`
- **Permission Scope Justifications**:
  - `storage:app`: Stores configured review scopes, aggregate playbook categories, short anonymized paraphrases + citation IDs, cached rehearsal results, backtest metrics, backfill checkpoints, and LLM spend ledger entries inside Atlassian-hosted Forge SQL.
  - `read:jira-work`: Reads Jira issue fields, workflow changelogs, and non-restricted comments for admin-configured review scopes, and verifies citation visibility at display time using `asUser()`. Dry Run requests no write scopes and never modifies Jira issues.

---

## 3. Clean-Instance Verification Runbook (README-Only Test)

Before clicking **Submit** in the Marketplace Partner Portal, verify on a fresh Jira Cloud site:
1. Upgrade local Node.js to `>=24.22.1` and authenticate: `npx forge login`.
2. Register & deploy production build:
   ```bash
   npx forge register
   npx forge lint
   npx forge deploy -e production
   ```
3. In **Atlassian Developer Console → Distribution**: enable **Sharing / Marketplace** for `production` and copy the public installation link.
4. Install onto a **fresh, unconfigured Jira Cloud site** using the installation link.
5. Follow only `README.md` instructions:
   - Open **Project Sidebar → Dry Run** → Quick Setup Wizard opens automatically on an empty site.
   - Click **Load Sample Data (0 LLM Calls)** → verify Playbooks (`HorizontalBarChart` + 5 cited categories), Backtest (`BarChart` + `"Sample data"` & `"Approximate"` labels), and Step 3 before/after rehearsal complete in under 2 minutes with `$0.00` spend.
   - Open any Jira issue → confirm **Dry Run** issue panel loads cleanly.
   - Open **Jira Apps → Dry Run Admin** → confirm scopes, budget cap (`$15.00`), kill switch, spend ledger (`$0.00`), and Integrations tab all load cleanly.

---

## 4. Submission Status Tracker

| Item | Status | Evidence / Action |
|---|---|---|
| Runs on Atlassian / zero egress / zero secrets audit | **PASS** | Verified by `src/lib/__tests__/hardening-audit.test.ts` |
| Minimum scopes (`storage:app`, `read:jira-work`) | **PASS** | Verified by `manifest.yml` & automated scope audit |
| `docs/PRIVACY.md`, `docs/SECURITY.md`, `docs/COST_AND_LIMITS.md` | **PASS** | Written in plain language & committed |
| Partner Portal identity/business verification | **PENDING (User Action)** | Complete in `marketplace.atlassian.com` Partner Portal with generic support email & SLA page |
| Production deploy (`forge deploy -e production`) & clean-site install | **PENDING (User Action)** | Requires Node `>=24.22.1` + `forge login` |
| Marketplace submission & AMKT review-ticket / listing URL | **PENDING (User Action)** | Record link here once submitted: `<RECORD_MARKETPLACE_LISTING_OR_AMKT_TICKET_URL>` |
