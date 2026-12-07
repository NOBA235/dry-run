# Dry Run — Demo Video Script (< 4:45)

- **Target Runtime**: **4:35 – 4:42** (strictly under **4:45**; Codegeist hard limit is 5:00)
- **Format**: 1080p screen recording + crisp voiceover, public YouTube URL: `<INSERT_YOUTUBE_PUBLIC_URL>`
- **Rule**: Every screen shown must be the real working Forge app on Jira Cloud matching what judges install via the installation link.

---

## Pre-Recording Setup (Before Pressing Record)
1. Fresh Jira Cloud site with **Dry Run** installed from the production installation link.
2. Have these browser tabs ready (zoomed to 110% for crisp readability):
   - **Tab 1**: Jira Project → **Dry Run** sidebar (clean empty state, or freshly loaded sample scope).
   - **Tab 2**: Jira Issue `MKT-129` (*New Year Bundle Promotion Email (Draft)*) with the **Dry Run** issue panel visible.
   - **Tab 3**: Jira Rovo Chat with **Dry Run Coach** selected.
   - **Tab 4**: External MCP client (e.g., Claude Desktop / Cursor / MCP Inspector) connected to **Dry Run MCP** (or Admin Integrations tab if showing graceful `"not available"` fallback).
   - **Tab 5**: Rovo Search showing published **Dry Run Playbooks** Teamwork Graph document (or Admin Integrations tab if preview connector is unavailable on the tenant).
3. Close unrelated notifications and browser bookmarks bar.

---

## Segment 1 — `0:00 – 0:30` | The Failure (30s)
- **Visual**: Show a typical Jira campaign brief (`MKT-105` / review timeline) bouncing back and forth between *In Legal Review* and *Changes Requested* three times — each time for routine missing items (missing legal disclaimer, unsubstantiated performance claim, missing terms link).
- **Voiceover**:
  > *"Every business team knows this loop. Marketing sends a campaign brief to Legal. Two days later, it bounces back for an unsubstantiated claim. They fix it, resubmit, wait two more days — and it bounces back again for a missing footer disclaimer. Three round trips, a week lost, all for objections Legal raises every single week. Generic checklists don't solve this because every reviewing team has its own real standards — buried in past Jira comments. That's why I built **Dry Run**: rehearse any review before you submit it."*

---

## Segment 2 — `0:30 – 1:15` | Dry Run Reads History & Builds a Cited Playbook (45s)
- **Visual**:
  1. Switch to **Tab 1** (Project Sidebar → **Dry Run**). Show the 3-step Quick Setup Wizard on an empty site.
  2. Click **Load Sample Data (0 LLM Calls)** (mention live backfill in Admin takes one click on real Jira history too, using resumable Forge Queues + Forge SQL).
  3. Switch to the **Playbooks** tab: show the **`Sample data`** badge, the native UI Kit **`HorizontalBarChart`** ranking the 5 recurring objections for *Legal Review Queue* (`9 of 19`, `8 of 19`, `6 of 19`, `6 of 19`, `5 of 19`), and the **`DynamicTable`**.
  4. Click **View Citations** on *"Missing required legal disclaimer or terms link"* → **`Modal`** opens showing exact past review citations (`MKT-102 · c-2-3`, `MKT-105 · c-5-r2`, `MKT-106 · c-6-3`) with anonymized short paraphrases.
- **Voiceover**:
  > *"Dry Run runs 100% on Atlassian Forge — Forge SQL, Forge Queues, and Forge LLMs, with zero external servers. On a fresh site, you can load a realistic Marketing-to-Legal sample dataset in one click with zero LLM calls, or point Admin at any real Jira review queue. Dry Run reads historical transitions and non-restricted comments, extracts recurring objections, and builds a team playbook. Notice the rule at the heart of Dry Run: **no citation, no warning**. Every category shows how often it caused a return — 9 of 19 requests for missing disclaimers — and links straight to verified past review comments, never storing raw comment bodies and never scoring individual people."*

---

## Segment 3 — `1:15 – 2:45` | Rehearse a New Request, Fix It, Pass First Time (1m 30s)
- **Visual**:
  1. Switch to **Tab 2** — open Jira issue `MKT-129` (*New Year Bundle Promotion Email (Draft)*) or the interactive Step 3 rehearsal workspace.
  2. Open the **Dry Run** `jira:issuePanel` and click **Run Dry Run**.
  3. Point to the calm copy (**"Likely objections to fix before review"** — never *"will be rejected"*), the ranked cards with counts (*"Returned in 9 of 19 returned requests"*), one-line fix hints, quoted submission evidence, and verified citations (`MKT-102`, `MKT-103`, `MKT-101`).
  4. Mention **permission-aware citations** (`asUser()` at display time masks any issue the viewer cannot read to `"Restricted source"`).
  5. Edit the draft text to add the missing footer terms link, exact promo expiration date/timezone, privacy/unsubscribe copy, and remove the unapproved third-party logo.
  6. Click **Run Dry Run** again → version-hash updates → clean result (**"No recurring objections flagged — ready to submit to Legal Review Queue"**).
- **Voiceover**:
  > *"Now let's rehearse a new draft before sending it to Legal. Here's a promotional bundle email. I open the Dry Run issue panel and click **Run Dry Run**. In seconds, Dry Run flags the exact recurring gaps from Legal's history — missing legal disclaimer, unclear offer dates and timezone, missing unsubscribe copy, and an unapproved partner logo. Each card gives a plain one-line fix hint and verified past review citations — and at display time, Dry Run checks permissions as the viewing user so restricted issues automatically mask to 'Restricted source'. Let's fix those gaps right in the draft: add the Terms link, exact expiration date and timezone, unsubscribe notice, and remove the unapproved logo. Re-run Dry Run — and it's clear. Instead of bouncing three times, this brief is ready to pass on the first review."*

---

## Segment 4 — `2:45 – 3:30` | Honest Chronological Backtest (45s)
- **Visual**:
  1. Return to **Tab 1** → open the **Backtest** tab.
  2. Highlight the **`Sample data`** and **`Approximate`** badges, the native **`BarChart`** comparing True Positives, False Positives, and False Negatives, and the plain-language explanation of the chronological **80% learn / 20% test** split.
  3. Briefly mention the Admin settings (`supportThreshold = 3`, `topK = 5`, `\$15.00` hard LLM spend cap through Feb 3, 2027, instant kill switch, and `$0.00` deterministic BM25 fallback).
- **Voiceover**:
  > *"How do you know a playbook actually predicts real returns? Dry Run ships with an honest chronological backtest. It trains only on the oldest 80% of review cycles and tests on the newest 20% with zero future leakage. It clearly flags when results come from sample data or reconstructed submit-time text, and reports real held-out recall and precision — zero false alarms on approved sample issues, and tuned defaults of support threshold 3 and top-5 categories. And in Dry Run Admin, every LLM call goes through one cost-guarded gateway with a hard 15-dollar cap and an instant deterministic BM25 fallback."*

---

## Segment 5 — `3:30 – 4:30` | Rovo Coach, MCP Client & Teamwork Graph (60s)
- **Visual** *(label each surface cleanly with an on-screen title card or browser tab visible)*:
  1. **Rovo Agent (`rovo:agent`) — Tab 3**: Ask **Dry Run Coach**: *"What does Legal usually send back?"* → Coach calls `get-playbook` and returns ranked categories with exact Jira issue keys & comment IDs. *(20s)*
  2. **MCP Tools (`rovo:mcp`) — Tab 4**: In an external MCP client connected to **Dry Run MCP**, invoke `rehearse-issue` on a draft brief → returns structured cited objections outside Jira. *(20s)*
  3. **Teamwork Graph (`graph:connector`) — Tab 5**: Open Rovo Search and search `"Legal disclaimer playbook"` → show the published **Dry Run Playbooks** `atlassian:document` entry with project-scoped permissions. *(20s)*
  *(Honest fallback rule: If `rovo:mcp` or `graph:connector` is in preview/unavailable on the recording site, show Dry Run Admin → **Agent & Preview Integrations** displaying the graceful `"not available"` status card clearly labelled — never fake a screenshot.)*
- **Voiceover**:
  > *"Dry Run's four core actions also power Atlassian's agent ecosystem. First, **Rovo Agent**: ask Dry Run Coach 'What does Legal usually send back?' and it responds with real cited categories — never guessing if a playbook doesn't exist. Second, **Rovo MCP**: external MCP clients connect directly to Dry Run's four tools so writers and engineers can rehearse a draft right from their workspace. Third, **Teamwork Graph**: Dry Run publishes aggregate, citation-backed playbook categories — never raw comments — so anyone can discover team review standards directly in Rovo Search."*

---

## Segment 6 — `4:30 – 4:45` | Who It Is For & Why It Matters (15s)
- **Visual**: Quick pull-back to the clean **Dry Run** Playbooks + Issue Panel view with the tagline overlay: **`Dry Run — Rehearse any review before you submit it.`**
- **Voiceover**:
  > *"Dry Run helps submitters learn faster and helps Legal, Security, Design, and Finance teams stop repeating the same review comments — 100% Runs on Atlassian, citation-grounded, and ready to try in under two minutes. Thanks for watching."*

---

## Video QA Checklist Before Uploading
- [ ] Total duration is strictly `< 4:45` (hard Codegeist cap: `5:00`).
- [ ] Audio is clear, balanced, and free of background hum.
- [ ] Every UI badge (`Sample data`, `Approximate`, Rovo / MCP / Teamwork Graph labels) is legible at 1080p.
- [ ] Video is uploaded to YouTube as **Public** (not Private).
- [ ] Public YouTube link pasted into `submission/DEVPOST.md` and `submission/CHECKLIST.md`.
