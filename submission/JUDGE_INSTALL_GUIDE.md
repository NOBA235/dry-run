# Dry Run — Judge Installation & Testing Guide

**Estimated time to full working experience**: **< 2 minutes** (with **\$0.00 LLM spend** via one-click Sample Data).

- **Production Installation Link**: `<INSERT_PRODUCTION_FORGE_INSTALL_LINK>`
- **Atlassian Marketplace Listing / AMKT Review Ticket**: `<INSERT_MARKETPLACE_LISTING_OR_AMKT_TICKET_URL>`
- **Demo Video (YouTube, Public)**: `<INSERT_YOUTUBE_PUBLIC_URL>`
- **Source Code**: `https://github.com/NOBA235/dry-run`

---

## Step 1 — Install Dry Run on Your Jira Cloud Site
1. Open the **Production Installation Link** above (tested in an incognito browser session).
2. Select your Jira Cloud site and approve the two minimal scopes:
   - `storage:app` (Atlassian Forge SQL storage for playbooks, checks, backtests, and spend ledger)
   - `read:jira-work` (read-only Jira access for configured review scopes and display-time `asUser()` permission checks)
   - *Note: Dry Run requests **no write scopes** and **no external network permissions** (100% Runs on Atlassian).*

---

## Step 2 — Load Sample Data (< 2 Minutes, 0 LLM Calls)
1. Open any Jira project on your site and click **Dry Run** in the left project sidebar (`jira:projectPage`).
2. Because your site starts with zero configured scopes, the **3-Step Quick Setup Wizard** opens automatically.
3. Click **Load Sample Data (0 LLM Calls)**.
4. Dry Run immediately populates the *Marketing → Legal Review Queue* sample dataset (`30` issues, `19` returned cycles, `5` recurring cited categories, and a chronological `80/20` backtest) with **zero Forge LLM calls** and labels all sample views **`Sample data`**.

---

## Step 3 — Run Your First Rehearsal & Explore Playbooks / Backtest
1. **Interactive Before/After Check (Wizard Step 3)**:
   - Click **Run Rehearsal** on the sample draft brief to see ranked **likely objections** (*"Returned in 9 of 19 returned requests"*), one-line fix hints, and verified past review citations (`MKT-102 · c-2-3`, `MKT-101 · c-1-2`).
   - Edit the draft text in Step 3 to add the missing disclaimer/terms/date details and click **Run Rehearsal** again to watch the flagged objections clear.
2. **Jira Issue Panel (`jira:issuePanel`)**:
   - Open any Jira issue in your project, expand the **Dry Run** issue panel, and click **Run Dry Run** to test live pre-submit feedback directly inside an issue.
3. **Playbooks & Backtest Tabs**:
   - Open **Playbooks** to view the native UI Kit `HorizontalBarChart`, `DynamicTable`, and click **View Citations** to open the verified citation `Modal`.
   - Open **Backtest** to inspect the chronological 80/20 held-out recall/precision `BarChart` and plain-language explanation (clearly marked **`Sample data`** and **`Approximate`**).

---

## Step 4 — Optional: Test Live Mode on Real Jira History
1. Open **Jira Apps → Dry Run Admin** (`jira:adminPage`).
2. Review the built-in cost controls:
   - **Hard LLM Budget Cap**: `\$15.00 USD` through `2027-02-03` (editable).
   - **Emergency LLM Kill Switch**: toggle ON at any time to verify Dry Run immediately blocks Forge LLM calls and switches to the `\$0.00` deterministic Okapi BM25 fallback with a clear UI notice.
   - **Spend Ledger**: shows exact token counts and estimated USD cost per call (`\$0.0000` after Sample Data mode).
3. Under **Review Scopes**, create a scope pointing to any Jira project with real historical workflow transitions (e.g., *Submitted* → *Returned* / *Approved*), then click **Start Backfill** to run the resumable Forge Queue ingestion (`15` issues/batch) and build a live playbook from your site's own non-restricted review comments.

---

## Step 5 — Test Rovo Coach, External MCP Client & Teamwork Graph
1. **Rovo Agent (`rovo:agent` — "Dry Run Coach")**:
   - Open **Rovo Chat** on your Atlassian site and select **Dry Run Coach**.
   - Try the built-in starter prompts:
     - *"What does Legal usually send back?"* → invokes `get-playbook` and returns cited categories.
     - *"Rehearse my draft before submitting to Legal"* → invokes `rehearse-issue`.
     - *"Explain the missing comparative claim substantiation objection"* → invokes `explain-objection`.
     - *"List the top return reasons across our review queues"* → invokes `list-top-returns`.
     - Ask about a non-existent queue (e.g., *"What does Procurement send back?"*) → verifies Coach politely refuses instead of guessing.
2. **External MCP Client (`rovo:mcp` — "Dry Run MCP")**:
   - Follow [docs/MCP_SETUP.md](../docs/MCP_SETUP.md) (and optional agent skill [docs/SKILL.md](../docs/SKILL.md)) to connect an external MCP client (Claude Desktop, Cursor, or MCP Inspector) to Atlassian's Forge MCP endpoint for your site.
   - Run `get-playbook` or `rehearse-issue` from your external client.
   - *Graceful degradation (P6)*: If `rovo:mcp` preview is not enabled on your tenant, Dry Run's core Jira UI continues normally and **Dry Run Admin → Agent & Preview Integrations** displays a clear `"not available"` status.
3. **Teamwork Graph Connector (`graph:connector` — "Dry Run Playbooks")**:
   - In Atlassian Admin (if enabled on the site), connect **Dry Run Playbooks** to publish aggregate cited playbook categories (zero raw comments, `PROJECT_USERS` permission scoping) into Rovo Search.
   - If Org Admin connector access is unavailable on a judge test site, **Dry Run Admin → Agent & Preview Integrations** surfaces a clean `"not available"` state without impacting Jira or Rovo flows.
