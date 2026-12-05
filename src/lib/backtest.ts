/**
 * Chronological 80/20 Backtest Engine & Parameter Tuner (Principle P3).
 *
 * - Splits completed review cycles strictly by time (oldest 80% learn, newest 20% test).
 * - Builds learn-only playbook counts from the oldest 80% (zero temporal leakage from test 20%).
 * - Evaluates each held-out test cycle and computes exact micro-averaged recall, precision, and F1.
 * - Marks isApproximate = true whenever submit-time text had to be reconstructed.
 * - Persists every backtest run into Forge SQL (backtests table).
 */

import { createHash } from 'node:crypto';
import type { Repositories } from '../db/repositories';
import { rehearseDeterministic } from './rehearsal';
import type { BacktestRun, CitationRef, PlaybookCategory, Severity } from './types';

export interface BacktestCycleInput {
  cycleId: string;
  issueKey: string;
  submittedAt: string;
  outcome: 'returned' | 'approved';
  summary: string;
  description: string;
  linkedConfluenceText?: string | null;
  /** Ground-truth canonical category slugs actually raised during this cycle (empty for approved-first-try). */
  actualCategorySlugs: string[];
  /** Citations for ground-truth objections in this cycle (used when this cycle is in the learn split). */
  objectionDetails?: Array<{
    categorySlug: string;
    label: string;
    severity: Severity;
    fixHint: string;
    commentId: string;
    paraphrase: string;
  }>;
}

export interface ClassificationMetrics {
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
  recall: number;
  precisionScore: number;
  f1: number;
}

export function computeClassificationMetrics(
  evaluations: Array<{ actual: Set<string>; predicted: Set<string> }>
): ClassificationMetrics {
  let tp = 0;
  let fp = 0;
  let fn = 0;

  for (const row of evaluations) {
    for (const p of row.predicted) {
      if (row.actual.has(p)) tp++;
      else fp++;
    }
    for (const a of row.actual) {
      if (!row.predicted.has(a)) fn++;
    }
  }

  const recall = tp + fn > 0 ? Number((tp / (tp + fn)).toFixed(3)) : 0;
  const precisionScore = tp + fp > 0 ? Number((tp / (tp + fp)).toFixed(3)) : 0;
  const f1 =
    recall + precisionScore > 0
      ? Number(((2 * recall * precisionScore) / (recall + precisionScore)).toFixed(3))
      : 0;

  return {
    truePositives: tp,
    falsePositives: fp,
    falseNegatives: fn,
    recall,
    precisionScore,
    f1,
  };
}

export function splitCyclesChronologically<T extends { submittedAt: string; issueKey: string; cycleId: string }>(
  cycles: T[],
  learnFraction = 0.8
): { learnCycles: T[]; testCycles: T[] } {
  const sorted = [...cycles].sort((a, b) => {
    const tDiff = Date.parse(a.submittedAt) - Date.parse(b.submittedAt);
    if (tDiff !== 0) return tDiff;
    const kDiff = a.issueKey.localeCompare(b.issueKey);
    return kDiff !== 0 ? kDiff : a.cycleId.localeCompare(b.cycleId);
  });

  if (sorted.length < 2) {
    return { learnCycles: sorted, testCycles: [] };
  }

  const splitIdx = Math.min(sorted.length - 1, Math.max(1, Math.floor(sorted.length * learnFraction)));
  return {
    learnCycles: sorted.slice(0, splitIdx),
    testCycles: sorted.slice(splitIdx),
  };
}

/**
 * Builds learn-split playbook categories strictly from learnCycles (zero test-set leakage).
 */
export function buildLearnSplitPlaybook(
  scopeId: string,
  learnCycles: BacktestCycleInput[],
  isSample = false
): PlaybookCategory[] {
  const returnedLearn = learnCycles.filter((c) => c.outcome === 'returned');
  const totalReturned = returnedLearn.length;

  const bySlug = new Map<
    string,
    {
      label: string;
      severity: Severity;
      fixHint: string;
      cycleIds: Set<string>;
      citations: CitationRef[];
    }
  >();

  for (const cyc of returnedLearn) {
    const details = cyc.objectionDetails ?? [];
    for (const d of details) {
      const entry = bySlug.get(d.categorySlug) ?? {
        label: d.label,
        severity: d.severity,
        fixHint: d.fixHint,
        cycleIds: new Set<string>(),
        citations: [],
      };
      entry.cycleIds.add(cyc.cycleId);
      if (entry.citations.length < 3) {
        entry.citations.push({
          issueKey: cyc.issueKey,
          commentId: d.commentId,
          paraphrase: d.paraphrase,
        });
      }
      bySlug.set(d.categorySlug, entry);
    }
  }

  const now = new Date().toISOString();
  return [...bySlug.entries()]
    .map(([slug, data]) => ({
      id: `learn_${slug}`,
      scopeId,
      slug,
      label: data.label,
      severity: data.severity,
      fixHint: data.fixHint,
      returnedCycleCount: data.cycleIds.size,
      totalReturnedCycles: totalReturned,
      exampleCitations: data.citations,
      isSample,
      updatedAt: now,
    }))
    .sort((a, b) => b.returnedCycleCount - a.returnedCycleCount);
}

export interface BacktestOptions {
  scopeId: string;
  supportThreshold: number;
  topK: number;
  isApproximate: boolean;
  approximateReason: string | null;
  isSample?: boolean;
  /** Optional custom predictor (defaults to deterministic BM25/rule rehearsal so backtests cost $0 unless live mode requested). */
  predictMissingSlugs?: (
    cycle: BacktestCycleInput,
    eligibleTopK: PlaybookCategory[]
  ) => Promise<string[]> | string[];
}

export interface BacktestEvaluationOutput {
  run: BacktestRun;
  f1: number;
  learnEligibleCategoryCount: number;
  perTestCycle: Array<{
    issueKey: string;
    outcome: 'returned' | 'approved';
    actual: string[];
    predicted: string[];
  }>;
}

export async function runChronologicalBacktest(
  repos: Repositories | null,
  cycles: BacktestCycleInput[],
  options: BacktestOptions
): Promise<BacktestEvaluationOutput> {
  const { learnCycles, testCycles } = splitCyclesChronologically(cycles, 0.8);
  const learnPlaybook = buildLearnSplitPlaybook(options.scopeId, learnCycles, Boolean(options.isSample));

  const eligibleTopK = learnPlaybook
    .filter((c) => c.returnedCycleCount >= options.supportThreshold && c.exampleCitations.length > 0)
    .slice(0, options.topK);

  const evaluations: Array<{ actual: Set<string>; predicted: Set<string> }> = [];
  const perTestCycle: BacktestEvaluationOutput['perTestCycle'] = [];

  for (const tc of testCycles) {
    const predictedList = options.predictMissingSlugs
      ? await options.predictMissingSlugs(tc, eligibleTopK)
      : rehearseDeterministic(
          {
            summary: tc.summary,
            description: tc.description,
            linkedConfluenceText: tc.linkedConfluenceText,
          },
          eligibleTopK
        )
          .filter((a) => a.status === 'missing')
          .map((a) => a.categorySlug);

    const actualSet = new Set(tc.actualCategorySlugs);
    const predictedSet = new Set(predictedList);
    evaluations.push({ actual: actualSet, predicted: predictedSet });
    perTestCycle.push({
      issueKey: tc.issueKey,
      outcome: tc.outcome,
      actual: [...actualSet],
      predicted: [...predictedSet],
    });
  }

  const metrics = computeClassificationMetrics(evaluations);
  const runHash = createHash('sha256')
    .update(
      `${options.scopeId}|${options.supportThreshold}|${options.topK}|${learnCycles.length}|${testCycles.length}|${Boolean(options.isSample)}`
    )
    .digest('hex')
    .slice(0, 16);

  const runRecord: BacktestRun = {
    id: `bt_${runHash}`,
    scopeId: options.scopeId,
    splitMethod: 'time_80_20',
    isApproximate: options.isApproximate,
    approximateReason: options.isApproximate ? options.approximateReason : null,
    learnCycles: learnCycles.length,
    testCycles: testCycles.length,
    supportThreshold: options.supportThreshold,
    topK: options.topK,
    truePositives: metrics.truePositives,
    falsePositives: metrics.falsePositives,
    falseNegatives: metrics.falseNegatives,
    recall: metrics.recall,
    precisionScore: metrics.precisionScore,
    isSample: Boolean(options.isSample),
    createdAt: new Date().toISOString(),
  };

  if (repos) {
    await repos.backtests.upsert({
      id: runRecord.id,
      scopeId: runRecord.scopeId,
      splitMethod: runRecord.splitMethod,
      isApproximate: runRecord.isApproximate,
      approximateReason: runRecord.approximateReason,
      learnCycles: runRecord.learnCycles,
      testCycles: runRecord.testCycles,
      supportThreshold: runRecord.supportThreshold,
      topK: runRecord.topK,
      truePositives: runRecord.truePositives,
      falsePositives: runRecord.falsePositives,
      falseNegatives: runRecord.falseNegatives,
      recall: runRecord.recall,
      precisionScore: runRecord.precisionScore,
      isSample: runRecord.isSample,
    });
  }

  return {
    run: runRecord,
    f1: metrics.f1,
    learnEligibleCategoryCount: eligibleTopK.length,
    perTestCycle,
  };
}

export interface TuningGridRow {
  supportThreshold: number;
  topK: number;
  learnEligibleCategoryCount: number;
  recall: number;
  precisionScore: number;
  f1: number;
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
}

export interface TuningRecommendation {
  best: TuningGridRow;
  grid: TuningGridRow[];
}

export async function tuneBacktestParameters(
  cycles: BacktestCycleInput[],
  scopeId: string,
  thresholds = [2, 3, 4],
  topKs = [3, 5, 7]
): Promise<TuningRecommendation> {
  const grid: TuningGridRow[] = [];

  for (const supportThreshold of thresholds) {
    for (const topK of topKs) {
      const res = await runChronologicalBacktest(null, cycles, {
        scopeId,
        supportThreshold,
        topK,
        isApproximate: true,
        approximateReason: 'Parameter tuning grid run',
      });
      grid.push({
        supportThreshold,
        topK,
        learnEligibleCategoryCount: res.learnEligibleCategoryCount,
        recall: res.run.recall,
        precisionScore: res.run.precisionScore,
        f1: res.f1,
        truePositives: res.run.truePositives,
        falsePositives: res.run.falsePositives,
        falseNegatives: res.run.falseNegatives,
      });
    }
  }

  // Pick highest F1; tie-break on higher recall, then preference for default supportThreshold=3, topK=5
  const sorted = [...grid].sort((a, b) => {
    if (b.f1 !== a.f1) return b.f1 - a.f1;
    if (b.recall !== a.recall) return b.recall - a.recall;
    const aDist = Math.abs(a.supportThreshold - 3) + Math.abs(a.topK - 5);
    const bDist = Math.abs(b.supportThreshold - 3) + Math.abs(b.topK - 5);
    return aDist - bDist;
  });

  return {
    best: sorted[0],
    grid,
  };
}
