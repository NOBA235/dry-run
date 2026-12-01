/**
 * S7 — Teamwork Graph API read probe (Preview).
 *
 * Findings verified on developer.atlassian.com (2026-12-01):
 *   1. Teamwork Graph API is in Preview (transitioned from EAP).
 *   2. Raw arbitrary Cypher queries are blocked for new apps; curated/persisted queries are required.
 *   3. Requires fine-grained scopes (read:graph:<object>:<product>) and Organization Admin install.
 *   4. CRITICAL: Mutually exclusive with graph:connector in the same Forge app!
 *
 * Decision (DEC-004): Teamwork Graph reads are OPTIONAL and DROPPED from the main Dry Run app
 * so we can ship graph:connector (S6) cleanly while reading Jira/Confluence via @forge/api asUser().
 */

import api, { route } from '@forge/api';

export async function probeTeamworkGraphRead() {
  try {
    // Attempt a minimal read via asUser() against the Atlassian GraphQL gateway
    const res = await api.asUser().requestGraph(
      `query DryRunS7Probe { __typename }`
    );
    const body = await res.json();
    return {
      available: res.ok,
      status: res.status,
      body,
    };
  } catch (err) {
    // P6 graceful degradation: catch errors and return clear not-available state
    return {
      available: false,
      reason: err instanceof Error ? err.message : String(err),
      fallback: 'Use @forge/api asUser() Jira & Confluence REST APIs directly.',
    };
  }
}

export const _unusedRouteRef = route;
