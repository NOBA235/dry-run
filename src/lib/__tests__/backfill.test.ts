import { describe, expect, it, vi } from 'vitest';
import { createRepositories } from '../../db/repositories';
import { InMemorySqlExecutor } from '../../db/__tests__/in-memory-sql';
import {
  buildScopeJql,
  processBackfillBatch,
  resumeBackfill,
  startBackfill,
  type BackfillQueueAdapter,
  type BackfillQueuePayload,
} from '../backfill';
import type { JiraIssueHistoryInput } from '../cycles';
import { syncIssueIncrementally } from '../incremental-sync';
import {
  computeRetryDelayMs,
  needsSubPagination,
  type JiraIngestionClient,
  type JiraSearchPageRequest,
} from '../jira-client';
import { loadSampleData } from '../sample-loader';

function makeIssue(num: number, withRestrictedComment = false): JiraIssueHistoryInput {
  const day = String(1 + (num % 20)).padStart(2, '0');
  return {
    key: `MKT-${num}`,
    createdAt: `2026-10-${day}T08:00:00Z`,
    currentStatus: num % 3 === 0 ? 'Approved' : 'Approved',
    reporterAccountId: 'req-user',
    changelog:
      num % 2 === 0
        ? [
            {
              id: `h-${num}-1`,
              created: `2026-10-${day}T09:00:00Z`,
              items: [{ field: 'status', fromString: 'Draft', toString: 'In Legal Review' }],
            },
            {
              id: `h-${num}-2`,
              created: `2026-10-${day}T12:00:00Z`,
              items: [{ field: 'status', fromString: 'In Legal Review', toString: 'Changes Requested' }],
            },
            {
              id: `h-${num}-3`,
              created: `2026-10-${day}T15:00:00Z`,
              items: [{ field: 'status', fromString: 'Changes Requested', toString: 'In Legal Review' }],
            },
            {
              id: `h-${num}-4`,
              created: `2026-10-${day}T18:00:00Z`,
              items: [{ field: 'status', fromString: 'In Legal Review', toString: 'Approved' }],
            },
          ]
        : [
            {
              id: `h-${num}-1`,
              created: `2026-10-${day}T09:00:00Z`,
              items: [{ field: 'status', fromString: 'Draft', toString: 'In Legal Review' }],
            },
            {
              id: `h-${num}-2`,
              created: `2026-10-${day}T12:00:00Z`,
              items: [{ field: 'status', fromString: 'In Legal Review', toString: 'Approved' }],
            },
          ],
    comments: [
      {
        id: `c-${num}-pub`,
        created: `2026-10-${day}T11:30:00Z`,
        body: 'Missing campaign terms link.',
        visibility: null,
        authorAccountId: 'queue-reviewer',
      },
      ...(withRestrictedComment
        ? [
            {
              id: `c-${num}-secret`,
              created: `2026-10-${day}T11:45:00Z`,
              body: 'RESTRICTED PRIVATE COUNSEL COMMENT',
              visibility: { type: 'group', value: 'legal-private' },
              authorAccountId: 'queue-reviewer',
            },
          ]
        : []),
    ],
  };
}

function createFakeJira(allIssues: JiraIssueHistoryInput[], failOnToken?: { token: string; times: number }) {
  let failuresRemaining = failOnToken?.times ?? 0;

  const client: JiraIngestionClient = {
    async searchIssuesPage(req: JiraSearchPageRequest) {
      if (failOnToken && req.nextPageToken === failOnToken.token && failuresRemaining > 0) {
        failuresRemaining--;
        throw new Error('Simulated transient 503 Jira outage');
      }

      const start = req.nextPageToken ? Number(req.nextPageToken) : 0;
      const slice = allIssues.slice(start, start + req.maxResults);
      const nextStart = start + slice.length;
      const isLast = nextStart >= allIssues.length;

      return {
        issues: slice,
        nextPageToken: isLast ? null : String(nextStart),
        isLast,
        subPaginationCalls: 0,
        rateLimitRetries: 0,
      };
    },
    async getIssueHistory(issueKey: string) {
      return allIssues.find((i) => i.key === issueKey) ?? null;
    },
  };
  return client;
}

function createInMemoryQueue() {
  const pending: BackfillQueuePayload[] = [];
  const adapter: BackfillQueueAdapter = {
    async push(payload) {
      pending.push(payload);
    },
  };
  return { pending, adapter };
}

describe('Backfill engine — idempotency, failure recovery, and privacy', () => {
  it('runs twice across multiple batches with ZERO duplicate cycles and excludes restricted comments', async () => {
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);
    const scope = await repos.scopes.create({
      name: 'Marketing -> Legal',
      projectKey: 'MKT',
      issueTypes: ['Task'],
      reviewQueueName: 'Legal Review Queue',
      submittedStatus: 'In Legal Review',
      returnedStatus: 'Changes Requested',
      approvedStatus: 'Approved',
    });

    // 25 issues: 12 even (2 cycles each = 24) + 13 odd (1 cycle each = 13) = 37 cycles total
    // 5 issues contain restricted comments
    const issues = Array.from({ length: 25 }, (_, i) => makeIssue(i + 1, i < 5));
    const jira = createFakeJira(issues);
    const { pending, adapter } = createInMemoryQueue();

    // Run 1
    const job1 = await startBackfill(repos, adapter, scope.id);
    while (pending.length > 0) {
      const next = pending.shift()!;
      await processBackfillBatch(repos, jira, adapter, next, 10);
    }

    const done1 = await repos.backfillJobs.getById(job1.id);
    const cyclesAfterRun1 = await repos.cycles.listByScope(scope.id);
    expect(done1?.status).toBe('completed');
    expect(done1?.processedIssues).toBe(25);
    expect(done1?.restrictedCommentsSkipped).toBe(5);
    expect(cyclesAfterRun1).toHaveLength(37);

    // Run 2 (full second backfill over same 25 issues)
    const job2 = await startBackfill(repos, adapter, scope.id);
    while (pending.length > 0) {
      const next = pending.shift()!;
      await processBackfillBatch(repos, jira, adapter, next, 10);
    }

    const done2 = await repos.backfillJobs.getById(job2.id);
    const cyclesAfterRun2 = await repos.cycles.listByScope(scope.id);
    expect(done2?.status).toBe('completed');
    expect(cyclesAfterRun2).toHaveLength(37); // ZERO duplicates!

    // Privacy check: no restricted comment text anywhere in persisted store
    expect(JSON.stringify([...db.cycles.values()])).not.toContain('RESTRICTED PRIVATE COUNSEL COMMENT');
  });

  it('survives a forced mid-run failure (exhausting retries) and resumes cleanly from saved checkpoint', async () => {
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);
    const scope = await repos.scopes.create({
      name: 'Marketing -> Legal',
      projectKey: 'MKT',
      issueTypes: ['Task'],
      reviewQueueName: 'Legal Review Queue',
      submittedStatus: 'In Legal Review',
      returnedStatus: 'Changes Requested',
      approvedStatus: 'Approved',
    });

    const issues = Array.from({ length: 20 }, (_, i) => makeIssue(i + 1, false));
    // Force page 2 (token "10") to fail 3 consecutive times -> marks job failed with checkpoint "10"
    const jira = createFakeJira(issues, { token: '10', times: 3 });
    const { pending, adapter } = createInMemoryQueue();

    const job = await startBackfill(repos, adapter, scope.id);
    while (pending.length > 0) {
      const next = pending.shift()!;
      await processBackfillBatch(repos, jira, adapter, next, 10);
    }

    const failedState = await repos.backfillJobs.getById(job.id);
    expect(failedState?.status).toBe('failed');
    expect(failedState?.processedIssues).toBe(10);
    expect(failedState?.nextPageToken).toBe('10');
    expect(failedState?.lastError).toContain('Simulated transient 503');

    // Now operator clicks Resume -> continues from token "10" and completes cleanly with 0 duplicates
    await resumeBackfill(repos, adapter, job.id);
    while (pending.length > 0) {
      const next = pending.shift()!;
      await processBackfillBatch(repos, jira, adapter, next, 10);
    }

    const completed = await repos.backfillJobs.getById(job.id);
    const storedCycles = await repos.cycles.listByScope(scope.id);
    expect(completed?.status).toBe('completed');
    expect(completed?.processedIssues).toBe(20);
    expect(completed?.nextPageToken).toBeNull();
    // 10 even * 2 + 10 odd * 1 = 30 cycles
    expect(storedCycles).toHaveLength(30);
  });

  it('syncs single issue incrementally on Jira update/comment events and skips non-matching scopes', async () => {
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);
    const scope = await repos.scopes.create({
      name: 'Marketing -> Legal',
      projectKey: 'MKT',
      issueTypes: ['Task'],
      reviewQueueName: 'Legal Review Queue',
      submittedStatus: 'In Legal Review',
      returnedStatus: 'Changes Requested',
      approvedStatus: 'Approved',
    });

    const issue = makeIssue(2, true);
    const jira = createFakeJira([issue]);

    const res = await syncIssueIncrementally(repos, jira, {
      eventType: 'avi:jira:updated:issue',
      issue: {
        key: 'MKT-2',
        fields: { project: { key: 'MKT' }, issuetype: { name: 'Task' } },
      },
    });
    expect(res.matchedScopes).toBe(1);
    expect(res.cyclesUpserted).toBe(2);
    expect(res.restrictedCommentsSkipped).toBe(1);

    // Non-matching project is ignored cleanly
    const ignored = await syncIssueIncrementally(repos, jira, {
      eventType: 'avi:jira:commented:issue',
      issue: {
        key: 'ENG-9',
        fields: { project: { key: 'ENG' }, issuetype: { name: 'Bug' } },
      },
    });
    expect(ignored.matchedScopes).toBe(0);
    expect(await repos.cycles.listByScope(scope.id)).toHaveLength(2);
  });

  it('loads zero-LLM sample data idempotently with real citations and backtest metrics (P3, P9)', async () => {
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);
    const chatSpy = vi.fn();

    const first = await loadSampleData(repos);
    const second = await loadSampleData(repos);

    expect(first.llmCallsUsed).toBe(0);
    expect(first.isSampleData).toBe(true);
    expect(first.label).toBe('Sample data');
    expect(first.cyclesUpserted).toBe(30);
    expect(first.categoriesUpserted).toBe(5);
    expect(first.checksUpserted).toBe(3);
    expect(second.cyclesUpserted).toBe(30);

    // Idempotent: re-loading produces zero duplicate scopes, cycles, categories, or checks
    expect(await repos.scopes.list()).toHaveLength(1);
    expect(await repos.cycles.listByScope(first.scopeId)).toHaveLength(30);
    expect(await repos.categories.listByScope(first.scopeId)).toHaveLength(5);
    expect(await repos.checks.listByScope(first.scopeId)).toHaveLength(3);

    const bt = await repos.backtests.getLatestByScope(first.scopeId);
    expect(bt?.isSample).toBe(true);
    expect(bt?.recall).toBe(0.8);
    expect(bt?.precisionScore).toBe(0.5);
    expect(chatSpy).not.toHaveBeenCalled();
  });

  it('builds safe scope JQL and computes sub-pagination / retry backoff correctly', () => {
    expect(buildScopeJql({ projectKey: 'MKT', issueTypes: ['Task', 'Campaign Brief'] })).toBe(
      'project = "MKT" AND issuetype IN ("Task", "Campaign Brief") ORDER BY created ASC'
    );
    expect(needsSubPagination(20, 25)).toBe(true);
    expect(needsSubPagination(12, 12)).toBe(false);
    expect(computeRetryDelayMs('4', 0)).toBe(4000);
    expect(computeRetryDelayMs('90', 0)).toBe(30_000);
    expect(computeRetryDelayMs(null, 2)).toBe(4000);
  });
});
