/**
 * S3 — Backfill queue consumer spike.
 *
 * Reads up to 50 Jira issues with changelog & comments via POST /rest/api/3/search/jql
 * (the non-deprecated JQL endpoint using nextPageToken cursor pagination).
 * Handles:
 *   - Safe batch size (15 issues per queue event, well under 100 KB long-running payload cap)
 *   - 20-item expand truncation on comments and changelog -> falls back to dedicated endpoints
 *   - HTTP 429 rate-limit retries with Retry-After backoff
 *   - Excludes comments with visibility restrictions (P2)
 */

import api, { route } from '@forge/api';
import { Queue } from '@forge/events';

export const SAFE_BATCH_SIZE = 15;
export const SEARCH_JQL_SUBENTITY_CAP = 20;

export type BackfillJobPayload = {
  projectKey: string;
  targetIssueCount: number;
  nextPageToken?: string;
  processedSoFar: number;
};

export interface BackfillBatchMetrics {
  issuesRead: number;
  commentsRead: number;
  restrictedCommentsSkipped: number;
  changelogItemsRead: number;
  subPaginationCalls: number;
  rateLimitRetries: number;
  durationMs: number;
  hasMore: boolean;
}

export function computeRetryDelayMs(retryAfterHeader: string | null, attempt: number): number {
  if (retryAfterHeader) {
    const seconds = Number(retryAfterHeader);
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(seconds * 1000, 30_000);
    }
  }
  return Math.min(1000 * Math.pow(2, attempt), 30_000);
}

export function needsCommentPagination(commentField?: { total?: number; comments?: unknown[] }): boolean {
  if (!commentField) return false;
  const returned = commentField.comments?.length ?? 0;
  const total = commentField.total ?? returned;
  return total > returned || total > SEARCH_JQL_SUBENTITY_CAP;
}

export function needsChangelogPagination(changelogField?: { total?: number; histories?: unknown[] }): boolean {
  if (!changelogField) return false;
  const returned = changelogField.histories?.length ?? 0;
  const total = changelogField.total ?? returned;
  return total > returned || total > SEARCH_JQL_SUBENTITY_CAP;
}

async function fetchWithRetry(
  fetcher: () => Promise<Response>,
  maxAttempts = 3
): Promise<{ response: Response; retries: number }> {
  let retries = 0;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const response = await fetcher();
    if (response.status !== 429 && response.status < 500) {
      return { response, retries };
    }
    retries++;
    if (attempt < maxAttempts - 1) {
      const waitMs = computeRetryDelayMs(response.headers.get('retry-after'), attempt);
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    } else {
      return { response, retries };
    }
  }
  throw new Error('Unreachable retry state');
}

const backfillQueue = new Queue({ key: 's3-backfill-queue' });

export async function startBackfill(payload: { projectKey: string; targetIssueCount?: number }) {
  const job: BackfillJobPayload = {
    projectKey: payload.projectKey,
    targetIssueCount: payload.targetIssueCount ?? 50,
    processedSoFar: 0,
  };
  await backfillQueue.push({ body: job });
  return { queued: true, job };
}

export async function consumeBackfillBatch(event: { body: BackfillJobPayload }): Promise<BackfillBatchMetrics> {
  const startedAt = Date.now();
  const { projectKey, targetIssueCount, nextPageToken, processedSoFar } = event.body;
  const remaining = Math.max(0, targetIssueCount - processedSoFar);
  const pageSize = Math.min(SAFE_BATCH_SIZE, remaining);

  if (pageSize === 0) {
    return {
      issuesRead: 0,
      commentsRead: 0,
      restrictedCommentsSkipped: 0,
      changelogItemsRead: 0,
      subPaginationCalls: 0,
      rateLimitRetries: 0,
      durationMs: Date.now() - startedAt,
      hasMore: false,
    };
  }

  let rateLimitRetries = 0;
  let subPaginationCalls = 0;
  let commentsRead = 0;
  let restrictedCommentsSkipped = 0;
  let changelogItemsRead = 0;

  const { response, retries } = await fetchWithRetry(() =>
    api.asApp().requestJira(route`/rest/api/3/search/jql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        jql: `project = "${projectKey}" ORDER BY created DESC`,
        maxResults: pageSize,
        nextPageToken,
        fields: ['summary', 'status', 'created', 'comment'],
        expand: 'changelog',
      }),
    }) as unknown as Promise<Response>
  );
  rateLimitRetries += retries;

  if (!response.ok) {
    throw new Error(`Jira search/jql failed with ${response.status}`);
  }

  const page = (await response.json()) as {
    issues: Array<{
      key: string;
      fields: {
        comment?: { total: number; comments: Array<{ id: string; visibility?: unknown }> };
      };
      changelog?: { total: number; histories: Array<{ id: string; items: unknown[] }> };
    }>;
    nextPageToken?: string;
    isLast?: boolean;
  };

  for (const issue of page.issues) {
    let comments = issue.fields.comment?.comments ?? [];
    if (needsCommentPagination(issue.fields.comment)) {
      subPaginationCalls++;
      const cRes = await fetchWithRetry(() =>
        api.asApp().requestJira(route`/rest/api/3/issue/${issue.key}/comment?maxResults=100`) as unknown as Promise<Response>
      );
      rateLimitRetries += cRes.retries;
      if (cRes.response.ok) {
        const cData = (await cRes.response.json()) as {
          comments: Array<{ id: string; visibility?: unknown }>;
        };
        comments = cData.comments ?? [];
      }
    }

    for (const c of comments) {
      // P2: exclude restricted comments during app-level ingestion
      if (c.visibility) {
        restrictedCommentsSkipped++;
        continue;
      }
      commentsRead++;
    }

    let histories = issue.changelog?.histories ?? [];
    if (needsChangelogPagination(issue.changelog)) {
      subPaginationCalls++;
      const hRes = await fetchWithRetry(() =>
        api.asApp().requestJira(route`/rest/api/3/issue/${issue.key}/changelog?maxResults=100`) as unknown as Promise<Response>
      );
      rateLimitRetries += hRes.retries;
      if (hRes.response.ok) {
        const hData = (await hRes.response.json()) as {
          values: Array<{ id: string; items: unknown[] }>;
        };
        histories = hData.values ?? [];
      }
    }
    changelogItemsRead += histories.length;
  }

  const newProcessed = processedSoFar + page.issues.length;
  const hasMore = Boolean(page.nextPageToken) && !page.isLast && newProcessed < targetIssueCount;

  if (hasMore) {
    await backfillQueue.push({
      body: {
        projectKey,
        targetIssueCount,
        nextPageToken: page.nextPageToken,
        processedSoFar: newProcessed,
      },
      delayInSeconds: 1,
    });
  }

  const metrics: BackfillBatchMetrics = {
    issuesRead: page.issues.length,
    commentsRead,
    restrictedCommentsSkipped,
    changelogItemsRead,
    subPaginationCalls,
    rateLimitRetries,
    durationMs: Date.now() - startedAt,
    hasMore,
  };

  // Never log comment text or PII — only aggregate counts and timings
  console.log('S3 batch metrics:', JSON.stringify(metrics));
  return metrics;
}
