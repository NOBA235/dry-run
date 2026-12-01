# S5 — `rovo:mcp` Setup & External Client Verification Steps

**Status**: Preview (verified on `developer.atlassian.com`, 2026-12-01).

## Constraints
- An app can define at most **one** `rovo:mcp` module.
- `@forge/manifest@13.9.1` requires `tools:` (not `actions:`) under `rovo:mcp` and currently rejects `app.rovo` in local schema validation (re-verify on live deploy if Atlassian updates the schema for Preview).
- External MCP tool exposure is **disabled by default** on Atlassian sites.

## Admin Enablement Steps (Required Before External MCP Calls)
1. Deploy and install this spike app on your dev site (`npx forge register && npx forge deploy -e development && npx forge install -e development`).
2. Open **Atlassian Administration → Apps → Sites → `<your-site>` → Connected apps**.
3. Click the installed **Dry Run S5 Hello MCP** app.
4. Under **Tools**, toggle **ON** `Dry Run Hello Tool` (`s5-hello-action`).
5. Copy the UUID `<appId>` from `app.id` (`ari:cloud:ecosystem::app/<appId>`).
6. Configure an external MCP client (e.g., Claude Desktop, Cursor, or MCP Inspector) to connect via OAuth 2.1 to:
   ```text
   https://mcp.atlassian.com/forge/<appId>
   ```
7. Invoke `Dry Run Hello Tool` with `{ "callerName": "CodegeistTest" }` and confirm `{ "ok": true, "spike": "S5", ... }` returns.

## Fallback (P6 Graceful Degradation)
If `rovo:mcp` is unavailable on a customer/judge site or admin exposure is toggled off, core Dry Run rehearsal in Jira UI Kit and Rovo Agent (`rovo:agent`) remain unaffected; the Admin page displays a clear `"MCP not enabled"` setup guide.
