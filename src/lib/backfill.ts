/**
 * Batched, resumable, idempotent Jira history backfill engine.
 *
 * Design invariants:
 *  - Safe batch size: 15 issues per Forge Queue event (DEC-003).
 *  - Idempotent: cycles upsert on UNIQUE (scope_id, issue_key, cycle_number); running twice produces 0 duplicates.
 *  - Resumable: nextPageToken checkpoint is persisted after each batch so forced failures resume cleanly.
 *  - Privacy-safe: restricted comments are excluded in detectReviewCycles and never stored or logged.
 */

import type { Repositories } from '../db/repositories';
import { detectReviewCycles } from './cycles';
import type { JiraIngestionClient } from './jira-client';
import { createLogger, sanitizeString } from './logger';
import type { BackfillJob, ReviewScope } from './types';

export const BACKFILL_BATCH_SIZE = 15;
export const MAX_BATCH_RETRIES = 3;

export type BackfillQueuePayload = {
  jobId: string;
  scopeId: string;
};

export interface BackfillQueueAdapter {
  push(payload: BackfillQueuePayload, delayInSeconds?: number): Promise<void>;
}

export const forgeBackfillQueue: BackfillQueueAdapter = {
  async push(payload: BackfillQueuePayload, delayInSeconds?: number): Promise<void> {
    const { Queue } = await import('@forge/events');
    const queue = new Queue({ key: 'backfill-queue' });
    await queue.push({
      body: payload,
      ...(delayInSeconds && delayInSeconds > 0 ? { delayInSeconds } : {}),
    });
  },
};

export function buildScopeJql(scope: Pick<ReviewScope, 'projectKey' | 'issueTypes'>): string {
  const escapedProject = scope.projectKey.replace(/"/g, '\\"');
  const typesClause =
    scope.issueTypes.length > 0
      ? ` AND issuetype IN (${scope.issueTypes.map((t) => `"${t.replace(/"/g, '\\"')}"`).join(', ')})`
      : '';
  return `project = "${escapedProject}"${typesClause} ORDER BY created ASC`;
}

export async function startBackfill(
  repos: Repositories,
  queue: BackfillQueueAdapter,
  scopeId: string
): Promise<BackfillJob> {
  const scope = await repos.scopes.getById(scopeId);
  if (!scope) {
    throw new Error(`Scope not found: ${scopeId}`);
  }
  const job = await repos.backfillJobs.create(scopeId);
  await queue.push({ jobId: job.id, scopeId });
  return job;
}

export async function resumeBackfill(
  repos: Repositories,
  queue: BackfillQueueAdapter,
  jobId: string
): Promise<BackfillJob> {
  const job = await repos.backfillJobs.getById(jobId);
  if (!job) {
    throw new Error(`Backfill job not found: ${jobId}`);
  }
  if (job.status === 'completed') {
    return job;
  }

  const updated = await repos.backfillJobs.updateProgress(job.id, {
    status: 'queued',
    nextPageToken: job.nextPageToken,
    processedIssues: job.processedIssues,
    cyclesUpserted: job.cyclesUpserted,
    eligibleCommentsFound: job.eligibleCommentsFound,
    restrictedCommentsSkipped: job.restrictedCommentsSkipped,
    attemptCount: 0,
    lastError: null,
  });

  await queue.push({ jobId: job.id, scopeId: job.scopeId });
  return updated ?? job;
}

export interface ProcessBatchResult {
  job: BackfillJob;
  batchIssues: number;
  batchCycles: number;
  batchRestrictedSkipped: number;
  enqueuedNext: boolean;
  durationMs: number;
}

export async function processBackfillBatch(
  repos: Repositories,
  jira: JiraIngestionClient,
  queue: BackfillQueueAdapter,
  payload: BackfillQueuePayload,
  batchSize = BACKFILL_BATCH_SIZE
): Promise<ProcessBatchResult> {
  const logger = createLogger('backfill');
  const startedAt = Date.now();

  const job = await repos.backfillJobs.getById(payload.jobId);
  if (!job) {
    throw new Error(`Backfill job not found: ${payload.jobId}`);
  }
  if (job.status === 'completed') {
    return {
      job,
      batchIssues: 0,
      batchCycles: 0,
      batchRestrictedSkipped: 0,
      enqueuedNext: false,
      durationMs: Date.now() - startedAt,
    };
  }

  const scope = await repos.scopes.getById(payload.scopeId);
  if (!scope) {
    const failed = await repos.backfillJobs.updateProgress(job.id, {
      status: 'failed',
      nextPageToken: job.nextPageToken,
      processedIssues: job.processedIssues,
      cyclesUpserted: job.cyclesUpserted,
      eligibleCommentsFound: job.eligibleCommentsFound,
      restrictedCommentsSkipped: job.restrictedCommentsSkipped,
      attemptCount: job.attemptCount + 1,
      lastError: 'Review scope no longer exists.',
    });
    return {
      job: failed ?? job,
      batchIssues: 0,
      batchCycles: 0,
      batchRestrictedSkipped: 0,
      enqueuedNext: false,
      durationMs: Date.now() - startedAt,
    };
  }

  // Mark running before fetching so UI reflects live progress
  await repos.backfillJobs.updateProgress(job.id, {
    status: 'running',
    nextPageToken: job.nextPageToken,
    processedIssues: job.processedIssues,
    cyclesUpserted: job.cyclesUpserted,
    eligibleCommentsFound: job.eligibleCommentsFound,
    restrictedCommentsSkipped: job.restrictedCommentsSkipped,
    attemptCount: job.attemptCount,
    lastError: null,
  });

  try {
    const jql = buildScopeJql(scope);
    const page = await jira.searchIssuesPage({
      jql,
      maxResults: batchSize,
      nextPageToken: job.nextPageToken,
    });

    let batchCycles = 0;
    let batchEligibleComments = 0;
    let batchRestrictedSkipped = 0;

    for (const issue of page.issues) {
      const detected = detectReviewCycles(issue, scope);
      batchRestrictedSkipped += detected.restrictedCommentsSkipped;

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
        batchCycles++;
        batchEligibleComments += cyc.reviewComments.length;
      }
    }

    const hasMore = !page.isLast && Boolean(page.nextPageToken);
    const nextStatus = hasMore ? 'running' : 'completed';
    const completedAt = hasMore ? null : new Date().toISOString();

    const updatedJob = (await repos.backfillJobs.updateProgress(job.id, {
      status: nextStatus,
      nextPageToken: hasMore ? page.nextPageToken : null,
      processedIssues: job.processedIssues + page.issues.length,
      cyclesUpserted: job.cyclesUpserted + batchCycles,
      eligibleCommentsFound: job.eligibleCommentsFound + batchEligibleComments,
      restrictedCommentsSkipped: job.restrictedCommentsSkipped + batchRestrictedSkipped,
      attemptCount: 0,
      lastError: null,
      completedAt,
    }))!;

    if (hasMore) {
      await queue.push({ jobId: job.id, scopeId: scope.id }, 1);
    }

    const durationMs = Date.now() - startedAt;
    logger.info('backfill_batch_processed', {
      jobId: job.id,
      scopeId: scope.id,
      batchIssues: page.issues.length,
      batchCycles,
      batchRestrictedSkipped,
      hasMore,
      durationMs,
    });

    return {
      job: updatedJob,
      batchIssues: page.issues.length,
      batchCycles,
      batchRestrictedSkipped,
      enqueuedNext: hasMore,
      durationMs,
    };
  } catch (err) {
    const nextAttempt = job.attemptCount + 1;
    const safeErr = sanitizeString(err instanceof Error ? err.message : String(err));
    const willRetry = nextAttempt < MAX_BATCH_RETRIES;

    const failedJob = (await repos.backfillJobs.updateProgress(job.id, {
      status: willRetry ? 'queued' : 'failed',
      nextPageToken: job.nextPageToken, // Preserve checkpoint for exact resumption
      processedIssues: job.processedIssues,
      cyclesUpserted: job.cyclesUpserted,
      eligibleCommentsFound: job.eligibleCommentsFound,
      restrictedCommentsSkipped: job.restrictedCommentsSkipped,
      attemptCount: nextAttempt,
      lastError: safeErr,
    }))!;

    if (willRetry) {
      await queue.push({ jobId: job.id, scopeId: scope.id }, Math.min(30, nextAttempt * 5));
    }

    logger.warn('backfill_batch_failed', {
      jobId: job.id,
      scopeId: scope.id,
      attempt: nextAttempt,
      willRetry,
      error: safeErr,
    });

    return {
      job: failedJob,
      batchIssues: 0,
      batchCycles: 0,
      batchRestrictedSkipped: 0,
      enqueuedNext: willRetry,
      durationMs: Date.now() - startedAt,
    };
  }
}
