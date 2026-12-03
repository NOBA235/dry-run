/**
 * Pure review-cycle detection and comment-window attribution.
 *
 * Handles:
 *  - Single-pass approvals, single & multi-bounce re-submissions
 *  - Skipped workflow statuses (direct Draft -> Returned or Draft -> Approved)
 *  - Intermediate statuses while in review (e.g. "Waiting on Info")
 *  - Issues created directly in the submitted status or still in review
 *  - Out-of-order changelog histories and non-status changelog noise
 *  - Strict exclusion of restricted comments (visibility set — P2)
 *  - Exclusion of submitter/requester comments (accountId used ephemerally, never stored)
 */

import type { CycleOutcome } from './types';

export interface ScopeWorkflowConfig {
  submittedStatus: string;
  returnedStatus: string;
  approvedStatus: string;
}

export interface JiraChangelogItem {
  field: string;
  fromString?: string | null;
  toString?: string | null;
}

export interface JiraChangelogHistory {
  id: string;
  created: string;
  items: JiraChangelogItem[];
}

export interface JiraCommentInput {
  id: string;
  created: string;
  body: unknown;
  /** Present when comment is restricted to a Jira role/group. MUST be excluded (P2). */
  visibility?: unknown | null;
  /** Ephemeral Jira accountId used solely to filter out requester's own comments; never persisted. */
  authorAccountId?: string | null;
}

export interface JiraIssueHistoryInput {
  key: string;
  createdAt: string;
  currentStatus: string;
  reporterAccountId?: string | null;
  changelog: JiraChangelogHistory[];
  comments: JiraCommentInput[];
}

export interface EligibleCycleComment {
  commentId: string;
  created: string;
  plainText: string;
}

export interface DetectedCycle {
  issueKey: string;
  cycleNumber: number;
  submittedAt: string;
  resolvedAt: string | null;
  outcome: CycleOutcome;
  /** Eligible non-restricted, non-requester comments attributed to this returned cycle. */
  reviewComments: EligibleCycleComment[];
}

export interface CycleDetectionResult {
  cycles: DetectedCycle[];
  restrictedCommentsSkipped: number;
  requesterCommentsSkipped: number;
}

/** Grace window (ms) after return transition to capture reviewer comments posted right after clicking Return. */
const POST_RETURN_GRACE_MS = 5 * 60 * 1000;

export function normalizeStatus(status: string | null | undefined): string {
  return (status ?? '').trim().toLowerCase();
}

/**
 * Extracts plain text from either a string or Jira Atlassian Document Format (ADF) JSON tree.
 */
export function extractPlainTextFromAdf(body: unknown): string {
  if (typeof body === 'string') return body.trim();
  if (!body || typeof body !== 'object') return '';

  const parts: string[] = [];
  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    const obj = node as { type?: string; text?: string; content?: unknown[] };
    if (typeof obj.text === 'string') {
      parts.push(obj.text);
    }
    if (Array.isArray(obj.content)) {
      for (const child of obj.content) {
        walk(child);
      }
      if (obj.type === 'paragraph' || obj.type === 'listItem' || obj.type === 'heading') {
        parts.push('\n');
      }
    }
  };

  walk(body);
  return parts
    .join(' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function isRestrictedComment(comment: JiraCommentInput): boolean {
  if (comment.visibility === null || comment.visibility === undefined) return false;
  if (typeof comment.visibility === 'object') {
    return Object.keys(comment.visibility as Record<string, unknown>).length > 0;
  }
  return Boolean(comment.visibility);
}

interface StatusTransition {
  from: string;
  to: string;
  at: string;
  atMs: number;
}

export function detectReviewCycles(
  issue: JiraIssueHistoryInput,
  scope: ScopeWorkflowConfig
): CycleDetectionResult {
  const submittedNorm = normalizeStatus(scope.submittedStatus);
  const returnedNorm = normalizeStatus(scope.returnedStatus);
  const approvedNorm = normalizeStatus(scope.approvedStatus);

  // 1. Sort changelog chronologically (preserving original order for identical timestamps)
  const indexedHistories = issue.changelog.map((h, idx) => ({
    history: h,
    idx,
    ms: Date.parse(h.created),
  }));
  indexedHistories.sort((a, b) => {
    const aMs = Number.isNaN(a.ms) ? 0 : a.ms;
    const bMs = Number.isNaN(b.ms) ? 0 : b.ms;
    return aMs !== bMs ? aMs - bMs : a.idx - b.idx;
  });

  const transitions: StatusTransition[] = [];
  for (const { history, ms } of indexedHistories) {
    for (const item of history.items ?? []) {
      if (normalizeStatus(item.field) !== 'status') continue;
      transitions.push({
        from: normalizeStatus(item.fromString),
        to: normalizeStatus(item.toString),
        at: history.created,
        atMs: Number.isNaN(ms) ? 0 : ms,
      });
    }
  }

  const cycles: DetectedCycle[] = [];
  let nextCycleNumber = 1;
  let openCycle: { cycleNumber: number; submittedAt: string; submittedMs: number } | null = null;
  let lastEventTime = issue.createdAt;
  const createdMs = Date.parse(issue.createdAt);

  // Handle issues created directly in the Submitted status
  if (
    (transitions.length > 0 && transitions[0].from === submittedNorm) ||
    (transitions.length === 0 && normalizeStatus(issue.currentStatus) === submittedNorm)
  ) {
    openCycle = {
      cycleNumber: nextCycleNumber++,
      submittedAt: issue.createdAt,
      submittedMs: Number.isNaN(createdMs) ? 0 : createdMs,
    };
  }

  // 2. Walk status transitions
  for (const tr of transitions) {
    if (tr.to === submittedNorm) {
      if (!openCycle) {
        openCycle = {
          cycleNumber: nextCycleNumber++,
          submittedAt: tr.at,
          submittedMs: tr.atMs,
        };
      }
    } else if (tr.to === returnedNorm) {
      if (openCycle) {
        cycles.push({
          issueKey: issue.key,
          cycleNumber: openCycle.cycleNumber,
          submittedAt: openCycle.submittedAt,
          resolvedAt: tr.at,
          outcome: 'returned',
          reviewComments: [],
        });
        openCycle = null;
      } else {
        // Skipped explicit Submitted transition (e.g., Draft -> Returned)
        cycles.push({
          issueKey: issue.key,
          cycleNumber: nextCycleNumber++,
          submittedAt: lastEventTime,
          resolvedAt: tr.at,
          outcome: 'returned',
          reviewComments: [],
        });
      }
    } else if (tr.to === approvedNorm) {
      if (openCycle) {
        cycles.push({
          issueKey: issue.key,
          cycleNumber: openCycle.cycleNumber,
          submittedAt: openCycle.submittedAt,
          resolvedAt: tr.at,
          outcome: 'approved',
          reviewComments: [],
        });
        openCycle = null;
      } else {
        // Skipped explicit Submitted transition (e.g., Draft -> Approved)
        cycles.push({
          issueKey: issue.key,
          cycleNumber: nextCycleNumber++,
          submittedAt: lastEventTime,
          resolvedAt: tr.at,
          outcome: 'approved',
          reviewComments: [],
        });
      }
    }
    // Intermediate statuses leave openCycle open
    lastEventTime = tr.at;
  }

  if (openCycle) {
    cycles.push({
      issueKey: issue.key,
      cycleNumber: openCycle.cycleNumber,
      submittedAt: openCycle.submittedAt,
      resolvedAt: null,
      outcome: 'in_review',
      reviewComments: [],
    });
  }

  // 3. Filter comments strictly: drop restricted (P2) and requester comments
  let restrictedCommentsSkipped = 0;
  let requesterCommentsSkipped = 0;
  const eligibleComments: Array<EligibleCycleComment & { createdMs: number }> = [];

  for (const comment of issue.comments ?? []) {
    if (isRestrictedComment(comment)) {
      restrictedCommentsSkipped++;
      continue;
    }
    if (
      comment.authorAccountId &&
      issue.reporterAccountId &&
      comment.authorAccountId === issue.reporterAccountId
    ) {
      requesterCommentsSkipped++;
      continue;
    }
    const plainText = extractPlainTextFromAdf(comment.body);
    if (!plainText) continue;

    const cMs = Date.parse(comment.created);
    eligibleComments.push({
      commentId: comment.id,
      created: comment.created,
      plainText,
      createdMs: Number.isNaN(cMs) ? 0 : cMs,
    });
  }

  eligibleComments.sort((a, b) => a.createdMs - b.createdMs);

  // 4. Attribute each eligible comment to at most one returned cycle window
  const returnedCycles = cycles.filter((c) => c.outcome === 'returned' && c.resolvedAt !== null);
  const usedCommentIds = new Set<string>();

  for (let i = 0; i < returnedCycles.length; i++) {
    const cyc = returnedCycles[i];
    const startMs = Date.parse(cyc.submittedAt);
    const endMs = Date.parse(cyc.resolvedAt!);
    const nextCycle = returnedCycles[i + 1];
    const nextStartMs = nextCycle ? Date.parse(nextCycle.submittedAt) : Number.POSITIVE_INFINITY;
    const windowEndMs = Math.min(endMs + POST_RETURN_GRACE_MS, nextStartMs);

    for (const c of eligibleComments) {
      if (usedCommentIds.has(c.commentId)) continue;
      if (c.createdMs >= startMs && c.createdMs <= windowEndMs) {
        cyc.reviewComments.push({
          commentId: c.commentId,
          created: c.created,
          plainText: c.plainText,
        });
        usedCommentIds.add(c.commentId);
      }
    }
  }

  return {
    cycles,
    restrictedCommentsSkipped,
    requesterCommentsSkipped,
  };
}
