/**
 * Zero-LLM one-click Sample Data Loader (Principle P3 & P9).
 *
 * Loads the precomputed S10 sample fixture into Forge SQL idempotently with
 * ZERO Forge LLM calls so judges on an empty Jira site reach a populated
 * playbook, backtest, and working rehearsal in seconds.
 */

import sampleFixture from '../data/sample-fixture.json';
import type { Repositories } from '../db/repositories';
import type { Severity } from './types';

export interface SampleLoadResult {
  scopeId: string;
  scopeName: string;
  cyclesUpserted: number;
  categoriesUpserted: number;
  checksUpserted: number;
  backtestLoaded: boolean;
  llmCallsUsed: 0;
  isSampleData: true;
  label: 'Sample data';
}

export async function loadSampleData(repos: Repositories): Promise<SampleLoadResult> {
  const { scope, summary, playbook, backtest, sampleRehearsals } = sampleFixture;

  // 1. Upsert deterministic sample scope (idempotent)
  const savedScope = await repos.scopes.upsertWithId(scope.id, {
    name: scope.name,
    projectKey: scope.projectKey,
    issueTypes: ['Task', 'Campaign Brief'],
    reviewQueueName: scope.reviewQueueName,
    submittedStatus: scope.submittedStatus,
    returnedStatus: scope.returnedStatus,
    approvedStatus: scope.approvedStatus,
    isSample: true,
  });

  // 2. Upsert deterministic sample cycles matching fixture summary counts
  let cyclesUpserted = 0;
  const baseMs = Date.parse('2026-09-01T09:00:00.000Z');
  const dayMs = 24 * 60 * 60 * 1000;

  for (let i = 0; i < summary.totalIssues; i++) {
    const issueKey = `MKT-${101 + i}`;
    const submittedAt = new Date(baseMs + i * 3 * dayMs).toISOString();

    if (i < summary.returnedCycles) {
      const resolvedAt = new Date(baseMs + i * 3 * dayMs + dayMs).toISOString();
      await repos.cycles.upsert({
        scopeId: savedScope.id,
        issueKey,
        cycleNumber: 1,
        submittedAt,
        resolvedAt,
        outcome: 'returned',
        isSample: true,
      });
      cyclesUpserted++;
    } else if (i < summary.returnedCycles + summary.approvedFirstTryCycles) {
      const resolvedAt = new Date(baseMs + i * 3 * dayMs + dayMs).toISOString();
      await repos.cycles.upsert({
        scopeId: savedScope.id,
        issueKey,
        cycleNumber: 1,
        submittedAt,
        resolvedAt,
        outcome: 'approved',
        isSample: true,
      });
      cyclesUpserted++;
    } else {
      await repos.cycles.upsert({
        scopeId: savedScope.id,
        issueKey,
        cycleNumber: 1,
        submittedAt,
        resolvedAt: null,
        outcome: 'in_review',
        isSample: true,
      });
      cyclesUpserted++;
    }
  }

  // 3. Upsert precomputed playbook categories with verified citations
  let categoriesUpserted = 0;
  for (const cat of playbook) {
    await repos.categories.upsert({
      scopeId: savedScope.id,
      slug: cat.categoryKey,
      label: cat.label,
      severity: cat.severity as Severity,
      fixHint: cat.fixHint,
      returnedCycleCount: cat.returnedCycleCount,
      totalReturnedCycles: cat.totalReturnedCycles,
      exampleCitations: cat.citations,
      isSample: true,
    });
    categoriesUpserted++;
  }

  // 4. Upsert honest precomputed 80/20 sample backtest run
  await repos.backtests.upsert({
    id: `bt_${savedScope.id}_sample_v1`,
    scopeId: savedScope.id,
    splitMethod: backtest.splitMethod,
    isApproximate: backtest.isApproximate,
    approximateReason: backtest.approximateReason,
    learnCycles: backtest.learnCycleCount,
    testCycles: backtest.testCycleCount,
    supportThreshold: backtest.supportThreshold,
    topK: backtest.topK,
    truePositives: backtest.truePositives,
    falsePositives: backtest.falsePositives,
    falseNegatives: backtest.falseNegatives,
    recall: backtest.recall,
    precisionScore: backtest.precision,
    isSample: true,
  });

  // 5. Upsert precomputed zero-LLM sample rehearsals
  let checksUpserted = 0;
  for (const reh of sampleRehearsals) {
    await repos.checks.upsert({
      scopeId: savedScope.id,
      issueKey: reh.issueKey,
      issueVersionHash: `sample-v1-${reh.issueKey.toLowerCase()}`,
      mode: 'sample_precomputed',
      resultJson: JSON.stringify(reh),
      llmCostUsd: 0,
    });
    checksUpserted++;
  }

  await repos.settings.update({ sampleModeEnabled: true });

  return {
    scopeId: savedScope.id,
    scopeName: savedScope.name,
    cyclesUpserted,
    categoriesUpserted,
    checksUpserted,
    backtestLoaded: true,
    llmCallsUsed: 0,
    isSampleData: true,
    label: 'Sample data',
  };
}
