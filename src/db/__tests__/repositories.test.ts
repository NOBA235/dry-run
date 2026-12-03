import { describe, expect, it } from 'vitest';
import { MIGRATIONS, runMigrations } from '../migrations';
import { createRepositories } from '../repositories';
import { InMemorySqlExecutor } from './in-memory-sql';

describe('SQL migrations', () => {
  it('defines all 9 required tables with idempotent CREATE TABLE IF NOT EXISTS', async () => {
    expect(MIGRATIONS.map((m) => m.name)).toEqual([
      'v001_create_settings',
      'v002_create_scopes',
      'v003_create_cycles',
      'v004_create_categories',
      'v005_create_objections',
      'v006_create_checks',
      'v007_create_backtests',
      'v008_create_spend_ledger',
      'v009_create_backfill_jobs',
    ]);

    for (const m of MIGRATIONS) {
      expect(m.statement).toContain('CREATE TABLE IF NOT EXISTS');
      // Privacy guard: never store raw full comment text
      expect(m.statement.toLowerCase()).not.toContain('comment_text');
      expect(m.statement.toLowerCase()).not.toContain('raw_body');
    }

    const enqueued: string[] = [];
    const fakeRunner = {
      enqueue(name: string) {
        enqueued.push(name);
        return fakeRunner;
      },
      async run() {
        return enqueued;
      },
    };

    const applied = await runMigrations(fakeRunner as never);
    expect(applied).toHaveLength(9);
  });
});

describe('Typed SQL repositories', () => {
  it('initializes and updates default app settings', async () => {
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);

    const defaults = await repos.settings.getOrCreateDefault();
    expect(defaults.budgetCapUsd).toBe(15);
    expect(defaults.budgetPeriodEnd).toBe('2027-02-03');
    expect(defaults.killSwitch).toBe(false);
    expect(defaults.defaultModel).toBe('claude-haiku-5-5');

    const updated = await repos.settings.update({ budgetCapUsd: 10.5, killSwitch: true });
    expect(updated.budgetCapUsd).toBe(10.5);
    expect(updated.killSwitch).toBe(true);

    const reloaded = await repos.settings.getOrCreateDefault();
    expect(reloaded.budgetCapUsd).toBe(10.5);
    expect(reloaded.killSwitch).toBe(true);
  });

  it('persists, updates, lists, and deletes review scopes', async () => {
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);

    const created = await repos.scopes.create({
      name: 'Marketing -> Legal Review',
      projectKey: 'MKT',
      issueTypes: ['Task', 'Campaign Brief'],
      reviewQueueName: 'Legal Review Queue',
      submittedStatus: 'In Legal Review',
      returnedStatus: 'Changes Requested',
      approvedStatus: 'Approved',
    });

    expect(created.id).toMatch(/^scope_/);
    expect(created.issueTypes).toEqual(['Task', 'Campaign Brief']);

    const fetched = await repos.scopes.getById(created.id);
    expect(fetched?.name).toBe('Marketing -> Legal Review');

    const updated = await repos.scopes.update(created.id, {
      name: 'Marketing -> Legal Review v2',
      projectKey: 'MKT',
      issueTypes: ['Task'],
      reviewQueueName: 'Legal Review Queue',
      submittedStatus: 'In Legal Review',
      returnedStatus: 'Changes Requested',
      approvedStatus: 'Approved',
    });
    expect(updated?.name).toBe('Marketing -> Legal Review v2');
    expect(updated?.issueTypes).toEqual(['Task']);

    expect(await repos.scopes.list()).toHaveLength(1);
    expect(await repos.scopes.delete(created.id)).toBe(true);
    expect(await repos.scopes.list()).toHaveLength(0);
  });

  it('aggregates only completed spend in spend_ledger summary', async () => {
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);
    const settings = await repos.settings.getOrCreateDefault();

    await repos.spendLedger.record({
      purpose: 'extraction',
      model: 'claude-haiku-5-5',
      inputTokens: 100_000,
      outputTokens: 20_000,
      inputCreditsPer1M: 5,
      outputCreditsPer1M: 5,
      estimatedUsd: 0.1,
      status: 'completed',
    });
    await repos.spendLedger.record({
      purpose: 'rehearsal',
      model: 'claude-haiku-5-5',
      inputTokens: 0,
      outputTokens: 0,
      inputCreditsPer1M: 5,
      outputCreditsPer1M: 5,
      estimatedUsd: 0,
      status: 'blocked_cap',
    });

    const summary = await repos.spendLedger.getSummary(settings, 10);
    expect(summary.totalUsd).toBe(0.1);
    expect(summary.totalCalls).toBe(1);
    expect(summary.remainingUsd).toBe(14.9);
    expect(summary.isCapped).toBe(false);
    expect(summary.recentEntries).toHaveLength(2);
  });
});
