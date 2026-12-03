import type { ChatResponse } from '@forge/llm';
import { describe, expect, it, vi } from 'vitest';
import { createRepositories } from '../../db/repositories';
import { InMemorySqlExecutor } from '../../db/__tests__/in-memory-sql';
import { calculateCostUsd, LlmGateway, type LlmProviderAdapter } from '../llm-gateway';

function createMockProvider(overrides?: Partial<LlmProviderAdapter>): LlmProviderAdapter {
  return {
    list: vi.fn(async () => ({
      models: [
        {
          model: 'claude-haiku-5-5',
          status: 'active' as const,
          class: 'haiku' as const,
          pricing: { inputCreditsPerMillionTokens: 5, outputCreditsPerMillionTokens: 5 },
        },
      ],
    })),
    chat: vi.fn(async () => ({
      choices: [{ finish_reason: 'stop', message: { role: 'assistant' as const, content: '{"ok":true}' } }],
      usage: { input_tokens: 10_000, output_tokens: 2_000, total_tokens: 12_000 },
    })),
    ...overrides,
  };
}

describe('LlmGateway (single cost-guarded Forge LLM entrypoint)', () => {
  it('computes exact credit-to-USD costs', () => {
    // 2M input * 5 credits * $0.10 + 0.5M output * 5 credits * $0.50 = $1.00 + $1.25 = $2.25
    expect(calculateCostUsd(2_000_000, 500_000, { inputCreditsPer1M: 5, outputCreditsPer1M: 5 })).toBe(2.25);
  });

  it('executes chat(), logs tokens & USD cost to spend_ledger, and tracks remaining budget', async () => {
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);
    const provider = createMockProvider();
    const gateway = new LlmGateway(repos, provider);

    const res = await gateway.call({
      purpose: 'rehearsal',
      scopeId: 'scope_1',
      messages: [{ role: 'user', content: 'Check submission against top categories.' }],
      maxCompletionTokens: 500,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    // 10k input * 5/1M * $0.10 = $0.005; 2k output * 5/1M * $0.50 = $0.005 => $0.01
    expect(res.estimatedUsd).toBe(0.01);
    expect(res.inputTokens).toBe(10_000);
    expect(res.outputTokens).toBe(2_000);
    expect(res.remainingBudgetUsd).toBe(14.99);
    expect(provider.chat).toHaveBeenCalledTimes(1);

    const totalSpent = await repos.spendLedger.getTotalSpendUsd();
    expect(totalSpent).toBe(0.01);
  });

  it('blocks over-budget calls BEFORE calling Forge LLM and runs deterministic fallback (P5)', async () => {
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);
    await repos.settings.update({ budgetCapUsd: 0.001 });

    const provider = createMockProvider();
    const gateway = new LlmGateway(repos, provider);
    const fallback = vi.fn(() => ({ mode: 'deterministic_fallback', matches: ['claim-substantiation'] }));

    const res = await gateway.call({
      purpose: 'rehearsal',
      messages: [{ role: 'user', content: 'Draft campaign brief text' }],
      maxCompletionTokens: 1000,
      fallback,
    });

    expect(res.ok).toBe(false);
    expect(res.blocked).toBe(true);
    if (res.ok || !res.blocked) return;
    expect(res.blockReason).toBe('budget_cap');
    expect(res.fallbackResult).toEqual({ mode: 'deterministic_fallback', matches: ['claim-substantiation'] });
    expect(provider.chat).not.toHaveBeenCalled();
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(db.spendLedger[0].status).toBe('blocked_cap');
  });

  it('blocks calls immediately when admin kill switch is enabled (P5)', async () => {
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);
    await repos.settings.update({ killSwitch: true });

    const provider = createMockProvider();
    const gateway = new LlmGateway(repos, provider);

    const res = await gateway.call({
      purpose: 'extraction',
      messages: [{ role: 'user', content: 'Extract objections' }],
      fallback: () => 'fallback-ok',
    });

    expect(res.ok).toBe(false);
    expect(res.blocked).toBe(true);
    if (res.ok || !res.blocked) return;
    expect(res.blockReason).toBe('kill_switch');
    expect(res.fallbackResult).toBe('fallback-ok');
    expect(provider.chat).not.toHaveBeenCalled();
    expect(db.spendLedger[0].status).toBe('blocked_kill_switch');
  });

  it('handles provider timeouts gracefully, records error, and invokes fallback', async () => {
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);
    const provider = createMockProvider({
      chat: vi.fn(() => new Promise<ChatResponse>(() => {})), // never resolves
    });
    const gateway = new LlmGateway(repos, provider);

    const res = await gateway.call({
      purpose: 'rehearsal',
      messages: [{ role: 'user', content: 'Test timeout' }],
      timeoutMs: 25,
      fallback: () => ({ recovered: true }),
    });

    expect(res.ok).toBe(false);
    expect(res.blocked).toBe(false);
    if (res.ok || res.blocked) return;
    expect(res.error).toContain('timed out');
    expect(res.fallbackResult).toEqual({ recovered: true });
    expect(db.spendLedger[0].status).toBe('error');
  });

  it('falls back to static credit rates when provider.list() fails', async () => {
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);
    const provider = createMockProvider({
      list: vi.fn(async () => {
        throw new Error('list unavailable');
      }),
    });
    const gateway = new LlmGateway(repos, provider);

    const res = await gateway.call({
      purpose: 'rehearsal',
      messages: [{ role: 'user', content: 'Check' }],
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.estimatedUsd).toBe(0.01);
  });
});
