/**
 * Incremental sync for live Jira issue transitions and comment events.
 * Triggered by avi:jira:updated:issue and avi:jira:commented:issue (filter.ignoreSelf: true).
 */

import type { Repositories } from '../db/repositories';
import { detectReviewCycles } from './cycles';
import type { JiraIngestionClient } from './jira-client';
import { createLogger } from './logger';

export interface JiraTriggerEvent {
  eventType?: string;
  issue?: {
    key?: string;
    fields?: {
      project?: { key?: string };
      issuetype?: { name?: string };
    };
  };
}

export interface IncrementalSyncResult {
  matchedScopes: number;
  cyclesUpserted: number;
  restrictedCommentsSkipped: number;
}

export async function syncIssueIncrementally(
  repos: Repositories,
  jira: JiraIngestionClient,
  event: JiraTriggerEvent
): Promise<IncrementalSyncResult> {
  const logger = createLogger('incremental-sync');
  const issueKey = event?.issue?.key?.trim();
  const projectKey = event?.issue?.fields?.project?.key?.trim().toUpperCase();
  const issueTypeName = event?.issue?.fields?.issuetype?.name?.trim().toLowerCase();

  if (!issueKey || !projectKey) {
    return { matchedScopes: 0, cyclesUpserted: 0, restrictedCommentsSkipped: 0 };
  }

  const candidateScopes = await repos.scopes.findByProjectKey(projectKey);
  const matchingScopes = candidateScopes.filter((sc) => {
    if (sc.isSample) return false;
    if (!issueTypeName) return true;
    return sc.issueTypes.some((t) => t.trim().toLowerCase() === issueTypeName);
  });

  if (matchingScopes.length === 0) {
    return { matchedScopes: 0, cyclesUpserted: 0, restrictedCommentsSkipped: 0 };
  }

  const history = await jira.getIssueHistory(issueKey);
  if (!history) {
    return { matchedScopes: matchingScopes.length, cyclesUpserted: 0, restrictedCommentsSkipped: 0 };
  }

  let cyclesUpserted = 0;
  let restrictedCommentsSkipped = 0;

  for (const scope of matchingScopes) {
    const detected = detectReviewCycles(history, scope);
    restrictedCommentsSkipped += detected.restrictedCommentsSkipped;

    for (const cyc of detected.cycles) {
      await repos.cycles.upsert({
        scopeId: scope.id,
        issueKey: cyc.issueKey,
        cycleNumber: cyc.cycleNumber,
        submittedAt: cyc.submittedAt,
        resolvedAt: cyc.resolvedAt,
        outcome: cyc.outcome,
        isSample: false,
      });
      cyclesUpserted++;
    }
  }

  logger.info('incremental_sync_completed', {
    eventType: event.eventType ?? 'unknown',
    issueKey,
    matchedScopes: matchingScopes.length,
    cyclesUpserted,
    restrictedCommentsSkipped,
  });

  return {
    matchedScopes: matchingScopes.length,
    cyclesUpserted,
    restrictedCommentsSkipped,
  };
}
