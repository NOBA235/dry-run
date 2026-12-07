# Connecting External MCP Clients to Dry Run (`rovo:mcp`)

Dry Run exposes its four core review-rehearsal actions over Atlassian's **Rovo MCP** (`rovo:mcp` Preview module) so external AI clients (Claude Desktop, Cursor, MCP Inspector, etc.) can check draft work against your reviewing team's learned playbook before submission.

## Exposed MCP Tools

| Tool Key | Purpose |
|---|---|
| `get-playbook` | Returns recurring objection categories, counts, fix hints, and verified citations for a reviewing queue. |
| `rehearse-issue` | Rehearses a Jira `issueKey` (or raw `draftSummary` / `draftDescription`) against the playbook and returns cited likely objections. |
| `explain-objection` | Deep-dives a specific recurring objection category with counts, fix guidance, and past review citations. |
| `list-top-returns` | Lists the highest-frequency return reasons across one or all configured review scopes. |

## Prerequisites & Atlassian Admin Enablement

External MCP tool exposure is **disabled by default** on Atlassian Cloud sites.

1. Deploy and install Dry Run on your Jira Cloud site (`forge deploy` → `forge install`).
2. Load sample data (zero LLM calls) or backfill a live review scope in **Dry Run → Quick Setup Wizard** or **Dry Run Admin**.
3. Open **Atlassian Administration → Apps → Sites → `<your-site>` → Connected apps**.
4. Select **Dry Run** and open the **Tools** section.
5. Toggle **ON** the tools you want external MCP clients to invoke (`Get Review Playbook`, `Rehearse Issue Draft`, `Explain Review Objection`, `List Top Review Returns`).
6. Copy the `<appId>` UUID from your deployed app (`ari:cloud:ecosystem::app/<appId>` in `manifest.yml`).

## MCP Endpoint & Client Configuration

Dry Run's Forge MCP server URL follows Atlassian's standard OAuth 2.1 endpoint format:

```text
https://mcp.atlassian.com/forge/<appId>
```

### Example: Claude Desktop / Cursor MCP Config

```json
{
  "mcpServers": {
    "dry-run": {
      "url": "https://mcp.atlassian.com/forge/<appId>"
    }
  }
}
```

When you connect, complete the Atlassian OAuth 2.1 browser sign-in prompt so tool calls execute with your Jira permissions (`asUser()`).

## Example Prompts to Try in an External MCP Client

- *"Use Dry Run `get-playbook` for Legal Review Queue and summarize the top 3 recurring objections with their citations."*
- *"Use Dry Run `rehearse-issue` with `reviewQueue: 'Legal Review Queue'`, `draftSummary: 'Q4 Launch — Fastest Workflow Tool'`, and `draftDescription: 'Landing page with 25% off promo and signup form'`."*
- *"Use Dry Run `explain-objection` for `claim substantiation`."*

## Graceful Degradation ("Not Available" State)

`rovo:mcp` is an Atlassian **Preview** feature. If your site does not have external MCP enabled (or an admin has toggled tools off):
- Core Dry Run rehearsal in the **Jira Issue Panel**, **Playbooks / Backtest Project Page**, **Admin Console**, and **Rovo Coach** continues working without interruption.
- **Dry Run Admin → Agent & Preview Integrations** displays the exact setup status and fallback guidance.
