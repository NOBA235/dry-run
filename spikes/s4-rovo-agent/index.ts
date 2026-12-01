/**
 * S4 — Minimal Rovo Agent action handler.
 * Returns cited sample playbook categories and cleanly refuses unknown queues (P1, P3).
 */

export interface GetSpikePlaybookInput {
  reviewQueue?: string;
}

export async function getSpikePlaybook(payload: GetSpikePlaybookInput) {
  const queue = (payload?.reviewQueue ?? '').trim().toLowerCase();

  if (!queue.includes('legal')) {
    return {
      found: false,
      message:
        'No playbook exists for that review queue yet. Configure a review scope in Dry Run Admin or load Sample data.',
    };
  }

  return {
    found: true,
    isSampleData: true,
    label: 'Sample data',
    reviewQueue: 'Legal Review Queue',
    totalReturnedCycles: 18,
    categories: [
      {
        label: 'Missing comparative claim substantiation',
        returnedCount: 8,
        fixHint: 'Attach dated source data or replace superlatives with qualified wording.',
        citations: [
          { issueKey: 'MKT-101', commentId: 'c-1-2' },
          { issueKey: 'MKT-104', commentId: 'c-4-2' },
        ],
      },
      {
        label: 'Missing required legal disclaimer or terms link',
        returnedCount: 8,
        fixHint: 'Add the standard footer disclaimer and link to the current campaign Terms & Conditions page.',
        citations: [
          { issueKey: 'MKT-102', commentId: 'c-2-3' },
          { issueKey: 'MKT-106', commentId: 'c-6-3' },
        ],
      },
    ],
  };
}
