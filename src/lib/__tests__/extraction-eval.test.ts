import { describe, expect, it } from 'vitest';
import { createRepositories } from '../../db/repositories';
import { InMemorySqlExecutor } from '../../db/__tests__/in-memory-sql';
import {
  createSimulatedNoisyLlmProvider,
  runSyntheticEvaluation,
} from '../eval-harness';
import { LlmGateway } from '../llm-gateway';

describe('Synthetic ground-truth evaluation harness (recovery >= 80%, false categories, spend ledger)', () => {
  it('recovers >= 80% of planted categories with 0% false categories under simulated noisy Haiku LLM', async () => {
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);
    const provider = createSimulatedNoisyLlmProvider();
    const gateway = new LlmGateway(repos, provider);

    const report = await runSyntheticEvaluation(repos, gateway, 'simulated_llm');

    console.log('\n=== SYNTHETIC EVAL REPORT (simulated_llm) ===');
    console.log(JSON.stringify(report, null, 2));

    expect(report.plantedCategoryCount).toBe(6);
    expect(report.recoveryRatePct).toBeGreaterThanOrEqual(80);
    expect(report.falseCategoryCount).toBe(0);
    expect(report.falseCategoryRatePct).toBe(0);
    expect(report.hallucinatedCitationsDropped).toBe(3);
    expect(report.inventedCanonicalCategoriesDropped).toBe(1);
    expect(report.retriesPerformed).toBe(2);
    expect(report.cyclesSkippedAfterRetry).toBe(0);
    expect(report.spendLedger.completedCalls).toBeGreaterThan(0);
    expect(report.spendLedger.totalUsd).toBeGreaterThan(0);
    expect(report.spendLedger.totalUsd).toBeLessThan(0.05);
  });

  it('recovers >= 80% of planted categories with 0% false categories and $0.00 spend in deterministic fallback mode (P5)', async () => {
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);
    await repos.settings.update({ killSwitch: true });

    const provider = createSimulatedNoisyLlmProvider();
    const gateway = new LlmGateway(repos, provider);

    const report = await runSyntheticEvaluation(repos, gateway, 'deterministic_fallback');

    console.log('\n=== SYNTHETIC EVAL REPORT (deterministic_fallback) ===');
    console.log(JSON.stringify(report, null, 2));

    expect(report.plantedCategoryCount).toBe(6);
    expect(report.recoveryRatePct).toBeGreaterThanOrEqual(80);
    expect(report.falseCategoryCount).toBe(0);
    expect(report.spendLedger.completedCalls).toBe(0);
    expect(report.spendLedger.totalUsd).toBe(0);
  });
});
