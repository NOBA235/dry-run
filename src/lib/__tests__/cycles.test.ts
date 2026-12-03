import { describe, expect, it } from 'vitest';
import {
  detectReviewCycles,
  extractPlainTextFromAdf,
  type JiraIssueHistoryInput,
  type ScopeWorkflowConfig,
} from '../cycles';

const LEGAL_SCOPE: ScopeWorkflowConfig = {
  submittedStatus: 'In Legal Review',
  returnedStatus: 'Changes Requested',
  approvedStatus: 'Approved',
};

function makeHistory(id: string, created: string, from: string, to: string) {
  return {
    id,
    created,
    items: [{ field: 'status', fromString: from, toString: to }],
  };
}

describe('src/lib/cycles — review cycle edge cases', () => {
  it('1. detects a clean first-try approval cycle', () => {
    const issue: JiraIssueHistoryInput = {
      key: 'MKT-1',
      createdAt: '2026-10-01T08:00:00Z',
      currentStatus: 'Approved',
      changelog: [
        makeHistory('h1', '2026-10-01T10:00:00Z', 'Draft', 'In Legal Review'),
        makeHistory('h2', '2026-10-02T10:00:00Z', 'In Legal Review', 'Approved'),
      ],
      comments: [],
    };

    const res = detectReviewCycles(issue, LEGAL_SCOPE);
    expect(res.cycles).toHaveLength(1);
    expect(res.cycles[0]).toMatchObject({
      issueKey: 'MKT-1',
      cycleNumber: 1,
      outcome: 'approved',
      submittedAt: '2026-10-01T10:00:00Z',
      resolvedAt: '2026-10-02T10:00:00Z',
    });
  });

  it('2. handles single return followed by re-submission and approval (2 cycles)', () => {
    const issue: JiraIssueHistoryInput = {
      key: 'MKT-2',
      createdAt: '2026-10-01T08:00:00Z',
      currentStatus: 'Approved',
      reporterAccountId: 'req-1',
      changelog: [
        makeHistory('h1', '2026-10-01T10:00:00Z', 'Draft', 'In Legal Review'),
        makeHistory('h2', '2026-10-02T10:00:00Z', 'In Legal Review', 'Changes Requested'),
        makeHistory('h3', '2026-10-03T10:00:00Z', 'Changes Requested', 'In Legal Review'),
        makeHistory('h4', '2026-10-04T10:00:00Z', 'In Legal Review', 'Approved'),
      ],
      comments: [
        {
          id: 'c1',
          created: '2026-10-02T09:30:00Z',
          body: 'Missing claim substantiation.',
          authorAccountId: 'queue-1',
        },
        {
          id: 'c2',
          created: '2026-10-03T09:00:00Z',
          body: 'Updated the link, resubmitting.',
          authorAccountId: 'req-1',
        },
        {
          id: 'c3',
          created: '2026-10-04T09:50:00Z',
          body: 'Approved!',
          authorAccountId: 'queue-1',
        },
      ],
    };

    const res = detectReviewCycles(issue, LEGAL_SCOPE);
    expect(res.cycles).toHaveLength(2);
    expect(res.cycles[0].outcome).toBe('returned');
    expect(res.cycles[0].reviewComments.map((c) => c.commentId)).toEqual(['c1']);
    expect(res.cycles[1].outcome).toBe('approved');
    expect(res.cycles[1].reviewComments).toHaveLength(0);
    expect(res.requesterCommentsSkipped).toBe(1);
  });

  it('3. handles multi-bounce issues (3 returns then approval = 4 cycles) without double-counting comments', () => {
    const issue: JiraIssueHistoryInput = {
      key: 'MKT-3',
      createdAt: '2026-10-01T00:00:00Z',
      currentStatus: 'Approved',
      changelog: [
        makeHistory('h1', '2026-10-01T09:00:00Z', 'Draft', 'In Legal Review'),
        makeHistory('h2', '2026-10-01T12:00:00Z', 'In Legal Review', 'Changes Requested'),
        makeHistory('h3', '2026-10-02T09:00:00Z', 'Changes Requested', 'In Legal Review'),
        makeHistory('h4', '2026-10-02T12:00:00Z', 'In Legal Review', 'Changes Requested'),
        makeHistory('h5', '2026-10-03T09:00:00Z', 'Changes Requested', 'In Legal Review'),
        makeHistory('h6', '2026-10-03T12:00:00Z', 'In Legal Review', 'Changes Requested'),
        makeHistory('h7', '2026-10-04T09:00:00Z', 'Changes Requested', 'In Legal Review'),
        makeHistory('h8', '2026-10-04T12:00:00Z', 'In Legal Review', 'Approved'),
      ],
      comments: [
        { id: 'c1', created: '2026-10-01T11:30:00Z', body: 'Round 1 issue' },
        { id: 'c2', created: '2026-10-02T11:30:00Z', body: 'Round 2 issue' },
        { id: 'c3', created: '2026-10-03T11:30:00Z', body: 'Round 3 issue' },
      ],
    };

    const res = detectReviewCycles(issue, LEGAL_SCOPE);
    expect(res.cycles.map((c) => c.outcome)).toEqual(['returned', 'returned', 'returned', 'approved']);
    expect(res.cycles[0].reviewComments.map((c) => c.commentId)).toEqual(['c1']);
    expect(res.cycles[1].reviewComments.map((c) => c.commentId)).toEqual(['c2']);
    expect(res.cycles[2].reviewComments.map((c) => c.commentId)).toEqual(['c3']);
  });

  it('4. detects an issue still in review with null resolvedAt', () => {
    const issue: JiraIssueHistoryInput = {
      key: 'MKT-4',
      createdAt: '2026-10-01T08:00:00Z',
      currentStatus: 'In Legal Review',
      changelog: [makeHistory('h1', '2026-10-01T09:00:00Z', 'Draft', 'In Legal Review')],
      comments: [],
    };

    const res = detectReviewCycles(issue, LEGAL_SCOPE);
    expect(res.cycles).toHaveLength(1);
    expect(res.cycles[0].outcome).toBe('in_review');
    expect(res.cycles[0].resolvedAt).toBeNull();
  });

  it('5. detects returned issue that was never re-submitted', () => {
    const issue: JiraIssueHistoryInput = {
      key: 'MKT-5',
      createdAt: '2026-10-01T08:00:00Z',
      currentStatus: 'Changes Requested',
      changelog: [
        makeHistory('h1', '2026-10-01T09:00:00Z', 'Draft', 'In Legal Review'),
        makeHistory('h2', '2026-10-02T09:00:00Z', 'In Legal Review', 'Changes Requested'),
      ],
      comments: [{ id: 'c1', created: '2026-10-02T08:50:00Z', body: 'Missing disclaimer.' }],
    };

    const res = detectReviewCycles(issue, LEGAL_SCOPE);
    expect(res.cycles).toHaveLength(1);
    expect(res.cycles[0].outcome).toBe('returned');
    expect(res.cycles[0].reviewComments).toHaveLength(1);
  });

  it('6. handles skipped Submitted status (direct Draft -> Returned and Draft -> Approved)', () => {
    const skippedReturn: JiraIssueHistoryInput = {
      key: 'MKT-6A',
      createdAt: '2026-10-01T08:00:00Z',
      currentStatus: 'Changes Requested',
      changelog: [makeHistory('h1', '2026-10-01T15:00:00Z', 'Draft', 'Changes Requested')],
      comments: [{ id: 'c1', created: '2026-10-01T14:55:00Z', body: 'Sent back directly from Draft.' }],
    };
    const r1 = detectReviewCycles(skippedReturn, LEGAL_SCOPE);
    expect(r1.cycles).toHaveLength(1);
    expect(r1.cycles[0].outcome).toBe('returned');
    expect(r1.cycles[0].submittedAt).toBe('2026-10-01T08:00:00Z');
    expect(r1.cycles[0].reviewComments.map((c) => c.commentId)).toEqual(['c1']);

    const skippedApprove: JiraIssueHistoryInput = {
      key: 'MKT-6B',
      createdAt: '2026-10-01T08:00:00Z',
      currentStatus: 'Approved',
      changelog: [makeHistory('h1', '2026-10-01T15:00:00Z', 'Draft', 'Approved')],
      comments: [],
    };
    const r2 = detectReviewCycles(skippedApprove, LEGAL_SCOPE);
    expect(r2.cycles).toHaveLength(1);
    expect(r2.cycles[0].outcome).toBe('approved');
  });

  it('7. preserves open review cycle across intermediate triage statuses', () => {
    const issue: JiraIssueHistoryInput = {
      key: 'MKT-7',
      createdAt: '2026-10-01T08:00:00Z',
      currentStatus: 'Changes Requested',
      changelog: [
        makeHistory('h1', '2026-10-01T09:00:00Z', 'Draft', 'In Legal Review'),
        makeHistory('h2', '2026-10-01T11:00:00Z', 'In Legal Review', 'Waiting on Partner Info'),
        makeHistory('h3', '2026-10-02T11:00:00Z', 'Waiting on Partner Info', 'Changes Requested'),
      ],
      comments: [{ id: 'c1', created: '2026-10-02T10:30:00Z', body: 'Partner logo approval missing.' }],
    };

    const res = detectReviewCycles(issue, LEGAL_SCOPE);
    expect(res.cycles).toHaveLength(1);
    expect(res.cycles[0].submittedAt).toBe('2026-10-01T09:00:00Z');
    expect(res.cycles[0].resolvedAt).toBe('2026-10-02T11:00:00Z');
    expect(res.cycles[0].reviewComments.map((c) => c.commentId)).toEqual(['c1']);
  });

  it('8. handles issues created directly in the Submitted status', () => {
    const stillOpen: JiraIssueHistoryInput = {
      key: 'MKT-8A',
      createdAt: '2026-10-01T08:00:00Z',
      currentStatus: 'In Legal Review',
      changelog: [],
      comments: [],
    };
    const r1 = detectReviewCycles(stillOpen, LEGAL_SCOPE);
    expect(r1.cycles).toHaveLength(1);
    expect(r1.cycles[0].outcome).toBe('in_review');

    const laterReturned: JiraIssueHistoryInput = {
      key: 'MKT-8B',
      createdAt: '2026-10-01T08:00:00Z',
      currentStatus: 'Changes Requested',
      changelog: [makeHistory('h1', '2026-10-02T08:00:00Z', 'In Legal Review', 'Changes Requested')],
      comments: [],
    };
    const r2 = detectReviewCycles(laterReturned, LEGAL_SCOPE);
    expect(r2.cycles).toHaveLength(1);
    expect(r2.cycles[0].submittedAt).toBe('2026-10-01T08:00:00Z');
    expect(r2.cycles[0].outcome).toBe('returned');
  });

  it('9. sorts out-of-order changelog histories and ignores non-status updates', () => {
    const issue: JiraIssueHistoryInput = {
      key: 'MKT-9',
      createdAt: '2026-10-01T08:00:00Z',
      currentStatus: 'Approved',
      changelog: [
        makeHistory('h2', '2026-10-03T10:00:00Z', 'In Legal Review', 'Approved'),
        {
          id: 'h-noise',
          created: '2026-10-02T09:00:00Z',
          items: [{ field: 'priority', fromString: 'Low', toString: 'High' }],
        },
        makeHistory('h1', '2026-10-01T10:00:00Z', 'Draft', 'In Legal Review'),
      ],
      comments: [],
    };

    const res = detectReviewCycles(issue, LEGAL_SCOPE);
    expect(res.cycles).toHaveLength(1);
    expect(res.cycles[0].outcome).toBe('approved');
    expect(res.cycles[0].submittedAt).toBe('2026-10-01T10:00:00Z');
    expect(res.cycles[0].resolvedAt).toBe('2026-10-03T10:00:00Z');
  });

  it('10. matches status names case-insensitively with surrounding whitespace', () => {
    const issue: JiraIssueHistoryInput = {
      key: 'MKT-10',
      createdAt: '2026-10-01T08:00:00Z',
      currentStatus: 'changes requested',
      changelog: [
        makeHistory('h1', '2026-10-01T09:00:00Z', 'Draft', '  in legal review '),
        makeHistory('h2', '2026-10-01T12:00:00Z', 'in legal review', 'CHANGES REQUESTED'),
      ],
      comments: [],
    };

    const res = detectReviewCycles(issue, LEGAL_SCOPE);
    expect(res.cycles).toHaveLength(1);
    expect(res.cycles[0].outcome).toBe('returned');
  });

  it('11. captures reviewer comment posted within 5-minute post-return grace window', () => {
    const issue: JiraIssueHistoryInput = {
      key: 'MKT-11',
      createdAt: '2026-10-01T08:00:00Z',
      currentStatus: 'Changes Requested',
      changelog: [
        makeHistory('h1', '2026-10-01T09:00:00Z', 'Draft', 'In Legal Review'),
        makeHistory('h2', '2026-10-01T12:00:00Z', 'In Legal Review', 'Changes Requested'),
      ],
      comments: [
        { id: 'c-grace', created: '2026-10-01T12:02:00Z', body: 'Posted 2m after clicking return.' },
        { id: 'c-too-late', created: '2026-10-01T13:00:00Z', body: 'Unrelated later comment.' },
      ],
    };

    const res = detectReviewCycles(issue, LEGAL_SCOPE);
    expect(res.cycles[0].reviewComments.map((c) => c.commentId)).toEqual(['c-grace']);
  });

  it('12. strictly excludes restricted comments (visibility set — P2)', () => {
    const issue: JiraIssueHistoryInput = {
      key: 'MKT-12',
      createdAt: '2026-10-01T08:00:00Z',
      currentStatus: 'Changes Requested',
      changelog: [
        makeHistory('h1', '2026-10-01T09:00:00Z', 'Draft', 'In Legal Review'),
        makeHistory('h2', '2026-10-01T12:00:00Z', 'In Legal Review', 'Changes Requested'),
      ],
      comments: [
        {
          id: 'c-restricted',
          created: '2026-10-01T11:00:00Z',
          body: 'SECRET INTERNAL LEGAL NOTE',
          visibility: { type: 'role', value: 'Legal Counsel' },
        },
        {
          id: 'c-public',
          created: '2026-10-01T11:30:00Z',
          body: 'Public: please attach promo dates.',
          visibility: null,
        },
      ],
    };

    const res = detectReviewCycles(issue, LEGAL_SCOPE);
    expect(res.restrictedCommentsSkipped).toBe(1);
    expect(res.cycles[0].reviewComments.map((c) => c.commentId)).toEqual(['c-public']);
    expect(JSON.stringify(res.cycles)).not.toContain('SECRET INTERNAL LEGAL NOTE');
  });

  it('13. extracts clean text from Jira ADF JSON comments and handles issues that never entered review', () => {
    const adf = {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Missing GDPR opt-out link.' }],
        },
      ],
    };
    expect(extractPlainTextFromAdf(adf)).toBe('Missing GDPR opt-out link.');

    const neverReviewed: JiraIssueHistoryInput = {
      key: 'MKT-13',
      createdAt: '2026-10-01T08:00:00Z',
      currentStatus: 'Draft',
      changelog: [],
      comments: [],
    };
    const res = detectReviewCycles(neverReviewed, LEGAL_SCOPE);
    expect(res.cycles).toHaveLength(0);
  });
});
