import type { ChatResponse } from '@forge/llm';
import { describe, expect, it, vi } from 'vitest';
import { createRepositories } from '../../db/repositories';
import { InMemorySqlExecutor } from '../../db/__tests__/in-memory-sql';
import { LlmGateway, type LlmProviderAdapter } from '../llm-gateway';
import {
  rehearseDeterministic,
  rehearseSubmission,
  scoreCategoriesBm25,
} from '../rehearsal';
import { loadSampleData } from '../sample-loader';
import type { PlaybookCategory } from '../types';

function makeMockProvider(chatImpl: LlmProviderAdapter['chat']): LlmProviderAdapter {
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
    chat: vi.fn(chatImpl),
  };
}

async function seedLiveScopeWithPlaybook(db: InMemorySqlExecutor) {
  const repos = createRepositories(db);
  const scope = await repos.scopes.create({
    name: 'Marketing -> Legal Review',
    projectKey: 'MKT',
    issueTypes: ['Task'],
    reviewQueueName: 'Legal Review Queue',
    submittedStatus: 'In Legal Review',
    returnedStatus: 'Changes Requested',
    approvedStatus: 'Approved',
    isSample: false,
  });

  await repos.categories.upsert({
    scopeId: scope.id,
    slug: 'claim-substantiation',
    label: 'Missing comparative claim substantiation',
    severity: 'high',
    fixHint: 'Attach dated source data or benchmark study.',
    returnedCycleCount: 8,
    totalReturnedCycles: 18,
    exampleCitations: [
      { issueKey: 'MKT-101', commentId: 'c-1', paraphrase: 'Headline claims fastest tool without study.' },
      { issueKey: 'MKT-104', commentId: 'c-2', paraphrase: '3x metric lacks customer confirmation.' },
    ],
  });

  await repos.categories.upsert({
    scopeId: scope.id,
    slug: 'privacy-consent',
    label: 'Missing privacy notice or opt-out language',
    severity: 'high',
    fixHint: 'Add Privacy Policy link and unchecked opt-in consent.',
    returnedCycleCount: 6,
    totalReturnedCycles: 18,
    exampleCitations: [
      { issueKey: 'MKT-103', commentId: 'c-3', paraphrase: 'Lead form omits Privacy Notice link.' },
    ],
  });

  // Below default supportThreshold=3 -> should NOT be surfaced
  await repos.categories.upsert({
    scopeId: scope.id,
    slug: 'low-support-item',
    label: 'Rare font formatting issue',
    severity: 'low',
    fixHint: 'Use brand font.',
    returnedCycleCount: 2,
    totalReturnedCycles: 18,
    exampleCitations: [
      { issueKey: 'MKT-109', commentId: 'c-9', paraphrase: 'Off-brand header font.' },
    ],
  });

  return { repos, scope };
}

describe('Rehearsal Engine — caching, P1 citations, P2 masking, P5 fallback, cost', () => {
  it('calls LlmGateway once, surfaces only "missing" supported items, caches by version hash, and logs per-check cost', async () => {
    const db = new InMemorySqlExecutor();
    const { repos, scope } = await seedLiveScopeWithPlaybook(db);

    const provider = makeMockProvider(async (): Promise<ChatResponse> => ({
      choices: [
        {
          finish_reason: 'stop',
          message: {
            role: 'assistant',
            content: JSON.stringify({
              assessments: [
                {
                  category_slug: 'claim-substantiation',
                  status: 'missing',
                  quoted_snippet: 'The fastest workflow tool in the industry',
                  reason: 'Superlative claim has no benchmark study linked.',
                },
                {
                  category_slug: 'privacy-consent',
                  status: 'present',
                  quoted_snippet: 'Privacy Policy linked in footer',
                  reason: 'Privacy notice is already present.',
                },
                {
                  category_slug: 'low-support-item',
                  status: 'missing',
                  quoted_snippet: 'custom header',
                  reason: 'Should be ignored because support < 3.',
                },
              ],
            }),
          },
        },
      ],
      usage: { input_tokens: 720, output_tokens: 180, total_tokens: 900 },
    }));

    const gateway = new LlmGateway(repos, provider);
    const submission = {
      scopeId: scope.id,
      issueKey: 'MKT-201',
      summary: 'Q4 Launch Page — The fastest workflow tool in the industry',
      description: 'Landing page draft. Privacy Policy linked in footer.',
    };

    // Call 1: live LLM call
    const first = await rehearseSubmission(repos, gateway, submission);
    expect(first.status).toBe('ok');
    expect(first.mode).toBe('llm');
    expect(first.cacheHit).toBe(false);
    expect(first.checkedCategoryCount).toBe(2); // low-support-item excluded
    expect(first.likelyObjections).toHaveLength(1);
    expect(first.likelyObjections[0].categorySlug).toBe('claim-substantiation');
    expect(first.likelyObjections[0].countText).toBe('Returned in 8 of 18 similar requests');
    expect(first.likelyObjections[0].citations).toHaveLength(2);
    // 720 in * $0.50/1M + 180 out * $2.50/1M = $0.00036 + $0.00045 = $0.00081 per check
    expect(first.llmCostUsd).toBe(0.00081);
    expect(provider.chat).toHaveBeenCalledTimes(1);

    // Call 2: exact same draft -> cache hit with $0.00 cost and no extra LLM call
    const second = await rehearseSubmission(repos, gateway, submission);
    expect(second.cacheHit).toBe(true);
    expect(second.llmCostUsd).toBe(0);
    expect(provider.chat).toHaveBeenCalledTimes(1);

    // Call 3: linked Confluence page added -> version hash changes -> cache miss
    const third = await rehearseSubmission(repos, gateway, {
      ...submission,
      linkedConfluenceText: 'Confluence spec attached with Q4 benchmark study dated Nov 2026.',
    });
    expect(third.cacheHit).toBe(false);
    expect(provider.chat).toHaveBeenCalledTimes(2);
  });

  it('masks restricted citations at display time even on cache hits (Principle P2)', async () => {
    const db = new InMemorySqlExecutor();
    const { repos, scope } = await seedLiveScopeWithPlaybook(db);

    const provider = makeMockProvider(async (): Promise<ChatResponse> => ({
      choices: [
        {
          finish_reason: 'stop',
          message: {
            role: 'assistant',
            content: JSON.stringify({
              assessments: [
                {
                  category_slug: 'claim-substantiation',
                  status: 'missing',
                  quoted_snippet: 'fastest tool',
                  reason: 'Unsubstantiated claim.',
                },
              ],
            }),
          },
        },
      ],
      usage: { input_tokens: 500, output_tokens: 100 },
    }));

    const gateway = new LlmGateway(repos, provider);
    const submission = {
      scopeId: scope.id,
      issueKey: 'MKT-202',
      summary: 'Fastest tool announcement',
      description: 'Draft announcement.',
    };

    // User A can view both MKT-101 and MKT-104 (populates cache)
    const userARes = await rehearseSubmission(repos, gateway, submission, {
      visibilityChecker: async () => true,
    });
    expect(userARes.likelyObjections[0].restrictedSourceCount).toBe(0);
    expect(userARes.likelyObjections[0].citations[0].issueKey).toBe('MKT-101');

    // User B hits cache, but cannot view MKT-101 -> masked cleanly without leaking paraphrase!
    const userBRes = await rehearseSubmission(repos, gateway, submission, {
      visibilityChecker: async (key) => key !== 'MKT-101',
    });
    expect(userBRes.cacheHit).toBe(true);
    expect(userBRes.likelyObjections[0].restrictedSourceCount).toBe(1);
    expect(userBRes.likelyObjections[0].citations[0]).toEqual({
      restricted: true,
      issueKey: null,
      commentId: null,
      paraphrase: null,
    });
    expect(userBRes.likelyObjections[0].citations[1].issueKey).toBe('MKT-104');
  });

  it('runs deterministic BM25/keyword fallback when LLM kill switch is enabled and clears after fixes (P5)', async () => {
    const db = new InMemorySqlExecutor();
    const { repos, scope } = await seedLiveScopeWithPlaybook(db);
    await repos.settings.update({ killSwitch: true });

    const provider = makeMockProvider(async () => {
      throw new Error('LLM must not be called when kill switch is enabled');
    });
    const gateway = new LlmGateway(repos, provider);

    // Unfixed draft: triggers both claims & privacy
    const flagged = await rehearseSubmission(repos, gateway, {
      scopeId: scope.id,
      issueKey: 'MKT-203',
      summary: 'Launch page — #1 fastest workflow tool',
      description: 'Includes a lead-capture signup form for new enterprise trials.',
    });

    expect(flagged.mode).toBe('deterministic_fallback');
    expect(flagged.llmCostUsd).toBe(0);
    expect(flagged.fallbackNotice).toContain('kill switch');
    expect(flagged.likelyObjections.map((o) => o.categorySlug).sort()).toEqual([
      'claim-substantiation',
      'privacy-consent',
    ]);
    expect(provider.chat).not.toHaveBeenCalled();

    // Fixed draft: adds dated benchmark study + Privacy Notice & unsubscribe -> 0 likely objections!
    const fixed = await rehearseSubmission(repos, gateway, {
      scopeId: scope.id,
      issueKey: 'MKT-203',
      summary: 'Launch page — #1 fastest workflow tool',
      description:
        'Includes dated benchmark study (report quarter Q3 2026) and lead-capture signup form with Privacy Notice link and unchecked opt-in consent.',
    });
    expect(fixed.likelyObjections).toHaveLength(0);
  });

  it('scores custom non-domain playbooks with Okapi BM25 fallback and handles zero-LLM sample scopes (P9)', async () => {
    const customCat: PlaybookCategory = {
      id: 'cat_fin',
      scopeId: 'scope_fin',
      slug: 'missing-vendor-po',
      label: 'Missing vendor purchase order number',
      severity: 'high',
      fixHint: 'Attach signed procurement quote and ERP vendor code.',
      returnedCycleCount: 5,
      totalReturnedCycles: 9,
      exampleCitations: [
        { issueKey: 'FIN-12', commentId: 'c-1', paraphrase: 'Invoice request lacks purchase order number.' },
      ],
      isSample: false,
      updatedAt: '2026-12-01T00:00:00Z',
    };

    const bm25 = scoreCategoriesBm25('Vendor invoice request missing purchase order details', [customCat]);
    expect(bm25.get('missing-vendor-po')).toBeGreaterThan(0.8);

    const det = rehearseDeterministic(
      { summary: 'Vendor invoice request', description: 'Need approval for vendor purchase order invoice.' },
      [customCat]
    );
    expect(det[0].status).toBe('missing');

    // Zero-LLM sample scope check (P9)
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);
    const loaded = await loadSampleData(repos);
    const provider = makeMockProvider(async () => {
      throw new Error('Sample scope must NEVER call Forge LLM');
    });
    const gateway = new LlmGateway(repos, provider);

    const sampleCheck = await rehearseSubmission(repos, gateway, {
      scopeId: loaded.scopeId,
      issueKey: 'MKT-128',
      summary: 'Q4 Security Compliance One-Pager (Draft)',
      description: 'Sales one-pager claiming "Bank-grade zero-breach security" with AWS and ISO badges.',
    });
    expect(sampleCheck.mode).toBe('sample_precomputed');
    expect(sampleCheck.isSampleData).toBe(true);
    expect(sampleCheck.llmCostUsd).toBe(0);
    expect(sampleCheck.likelyObjections.length).toBeGreaterThan(0);
    expect(provider.chat).not.toHaveBeenCalled();
  });
});
