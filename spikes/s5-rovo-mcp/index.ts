/**
 * S5 — Minimal rovo:mcp hello tool handler.
 */

export async function helloMcpTool(payload: { callerName?: string }) {
  const caller = payload?.callerName?.trim() || 'external-mcp-client';
  return {
    ok: true,
    spike: 'S5',
    message: `Hello ${caller}! Dry Run rovo:mcp tool is reachable.`,
    timestamp: new Date().toISOString(),
  };
}
