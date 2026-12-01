# Platform Feasibility Spikes (`/spikes`)

Throwaway feasibility spikes for **Dry Run** (Codegeist 2026). Production application code is kept separate from `/spikes`.
See [../SPIKES.md](../SPIKES.md) for verified results, evidence, and architectural decisions.

## Index

| Spike | Directory / File | Purpose |
|---|---|---|
| S1 | `s1-forge-llm/` | Forge LLMs (`@forge/llm`), 20-comment structured JSON/citation test, Haiku vs Sonnet comparison, spend meter |
| S2 | `s2-submit-hook/` | Submit-time hook comparison: `jira:workflowValidator`, `jira:issuePanel`, `avi:jira:updated:issue` trigger |
| S3 | `s3-backfill/` | Forge Queue (`@forge/events`) consumer reading 50 issues via `/rest/api/3/search/jql` with 20-item cap fallback |
| S4 | `s4-rovo-agent/` | Minimal `rovo:agent` + `action` manifest and handler |
| S5 | `s5-rovo-mcp/` | `rovo:mcp` hello tool + `app.rovo` metadata + admin enablement steps |
| S6 | `s6-graph-connector/` | `graph:connector` publishing `atlassian:document` via `@forge/teamwork-graph` |
| S7 | `s7-teamwork-graph/` | Teamwork Graph API (`requestTeamworkGraph`) read probe + mutual-exclusion finding |
| S8 | `s8-uikit/` | `@forge/react` exported component & chart audit script |
| S9 | `s9-marketplace-checklist.md` | Atlassian Marketplace listing requirements & review timeline |
| S10 | `s10-seeding/` | 30-issue realistic Jira dev-site seeder + zero-LLM precomputed sample fixture |

## Local Verification Commands (from `/spikes`)

```bash
npm run typecheck
npm test
npm run audit:uikit
npm run seed:dry-run
```

## Live Cloud Verification (requires `forge login` + Atlassian Dev Site)

Each deployable spike (`s1-forge-llm`, `s2-submit-hook`, `s3-backfill`, `s4-rovo-agent`, `s5-rovo-mcp`, `s6-graph-connector`, `s7-teamwork-graph`) contains its own `manifest.yml` and handler source. Run from inside the spike folder after `npx forge login`:

```bash
npx forge register
npx forge lint
npx forge deploy -e development
npx forge install -e development
```
