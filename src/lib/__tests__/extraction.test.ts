import type { ChatResponse } from '@forge/llm';
import { describe, expect, it, vi } from 'vitest';
import { createRepositories } from '../../db/repositories';
import { InMemorySqlExecutor } from '../../db/__tests__/in-memory-sql';
import {
  extractCycleObjections,
  parseAndVerifyExtractionOutput,
} from '../extraction';
import { LlmGateway, type LlmProviderAdapter } from '../llm-gateway';
import {
  buildPlaybookForScope,
  canonicalizeDeterministic,
  getPlaybookForScope,
  parseCanonicalizationOutput,
} from '../playbook';
import { EXTRACTION_PROMPT_VERSION } from '../prompts';

function makeProvider(chatImpl: LlmProviderAdapter['chat']): LlmProviderAdapter {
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

describe('Pass 1 extraction — schema validation, P1 citations, 1-retry & fallback', () => {
  it('verifies comment_id strictly and drops hallucinated citations (P1)', () => {
    const allowed = new Set(['c-101', 'c-102']);
    const raw = `\`\`\`json
    {
      "objections": [
        {
          "category": "Missing disclaimer",
          "paraphrase": "Footer omits Terms & Conditions link.",
          "severity": "high",
          "evidence_needed": "Add Terms URL in footer.",
          "comment_id": "c-101"
        },
        {
          "category": "Invented issue",
          "paraphrase": "Hallucinated warning.",
          "severity": "low",
          "evidence_needed": "None",
          "comment_id": "c-999"
        }
      ]
    }
    \`\`\``;

    const res = parseAndVerifyExtractionOutput(raw, allowed);
    expect(res.valid).toBe(true);
    expect(res.accepted).toHaveLength(1);
    expect(res.accepted[0].commentId).toBe('c-101');
    expect(res.droppedInvalidCitation).toBe(1);
  });

  it('retries ONCE on invalid JSON and succeeds on repaired response', async () => {
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);
    let calls = 0;

    const provider = makeProvider(async (): Promise<ChatResponse> => {
      calls++;
      if (calls === 1) {
        return {
          choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '{ invalid json' } }],
          usage: { input_tokens: 200, output_tokens: 20 },
        };
      }
      return {
        choices: [
          {
            finish_reason: 'stop',
            message: {
              role: 'assistant',
              content: JSON.stringify({
                objections: [
                  {
                    category: 'Missing claim substantiation',
                    paraphrase: 'Superlative claim lacks benchmark.',
                    severity: 'high',
                    evidence_needed: 'Attach dated study.',
                    comment_id: 'c-1',
                  },
                ],
              }),
            },
          },
        ],
        usage: { input_tokens: 300, output_tokens: 90 },
      };
    });

    const gateway = new LlmGateway(repos, provider);
    const out = await extractCycleObjections(repos, gateway, {
      scopeId: 'scope_1',
      cycleId: 'cyc_1',
      issueKey: 'MKT-1',
      reviewQueueName: 'Legal Review Queue',
      comments: [{ commentId: 'c-1', created: '2026-10-01T10:00:00Z', plainText: 'No benchmark attached.' }],
    });

    expect(out.status).toBe('extracted');
    expect(out.retried).toBe(true);
    expect(out.persisted).toHaveLength(1);
    expect(out.persisted[0].promptVersion).toBe(EXTRACTION_PROMPT_VERSION);
    expect(calls).toBe(2);
  });

  it('skips and logs safely if BOTH first attempt and single retry fail validation', async () => {
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);
    let calls = 0;

    const provider = makeProvider(async (): Promise<ChatResponse> => {
      calls++;
      return {
        choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: 'not json at all' } }],
        usage: { input_tokens: 150, output_tokens: 25 },
      };
    });

    const gateway = new LlmGateway(repos, provider);
    const out = await extractCycleObjections(repos, gateway, {
      scopeId: 'scope_1',
      cycleId: 'cyc_2',
      issueKey: 'MKT-2',
      reviewQueueName: 'Legal Review Queue',
      comments: [{ commentId: 'c-2', created: '2026-10-01T10:00:00Z', plainText: 'Missing disclaimer.' }],
    });

    expect(out.status).toBe('skipped_invalid_output');
    expect(out.retried).toBe(true);
    expect(out.persisted).toHaveLength(0);
    expect(calls).toBe(2); // Exactly 1 retry, never infinite loop
  });

  it('falls back to deterministic extraction with verified comment_ids when kill switch is enabled (P5)', async () => {
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);
    await repos.settings.update({ killSwitch: true });

    const provider = makeProvider(async () => {
      throw new Error('Should not be called while kill switch is enabled');
    });
    const gateway = new LlmGateway(repos, provider);

    const out = await extractCycleObjections(repos, gateway, {
      scopeId: 'scope_1',
      cycleId: 'cyc_3',
      issueKey: 'MKT-3',
      reviewQueueName: 'Legal Review Queue',
      comments: [
        {
          commentId: 'c-3',
          created: '2026-10-01T10:00:00Z',
          plainText: '[Legal Review Queue] Returned: Missing GDPR unsubscribe opt-out link in email footer.',
        },
      ],
    });

    expect(out.status).toBe('fallback_extracted');
    expect(out.usedFallback).toBe(true);
    expect(out.llmCostUsd).toBe(0);
    expect(out.persisted).toHaveLength(1);
    expect(out.persisted[0].commentId).toBe('c-3');
    expect(provider.chat).not.toHaveBeenCalled();
  });
});

describe('Pass 2 canonicalization & playbook storage/read API', () => {
  it('drops invented canonical categories that match zero real extracted raw categories', () => {
    const validRaws = new Set(['Missing benchmark citation', 'Unsubstantiated performance claim']);
    const raw = JSON.stringify({
      categories: [
        {
          slug: 'claim-substantiation',
          label: 'Missing comparative claim substantiation',
          severity: 'high',
          fix_hint: 'Attach dated source data.',
          raw_categories: ['Missing benchmark citation', 'Unsubstantiated performance claim'],
        },
        {
          slug: 'invented',
          label: 'Invented category',
          severity: 'low',
          fix_hint: 'Should be dropped.',
          raw_categories: ['Does not exist in input'],
        },
      ],
    });

    const res = parseCanonicalizationOutput(raw, validRaws);
    expect(res.valid).toBe(true);
    expect(res.plans).toHaveLength(1);
    expect(res.droppedInvented).toBe(1);
  });

  it('clusters near-duplicate raw labels deterministically and serves ranked PlaybookReadResult', async () => {
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);
    await repos.settings.update({ killSwitch: true, supportThreshold: 2 });

    const scope = await repos.scopes.create({
      name: 'Marketing -> Legal',
      projectKey: 'MKT',
      issueTypes: ['Task'],
      reviewQueueName: 'Legal Review Queue',
      submittedStatus: 'In Review',
      returnedStatus: 'Changes Requested',
      approvedStatus: 'Approved',
    });

    const raws = [
      { issue: 'MKT-1', cyc: 'cyc_1', comment: 'c-1', raw: 'Unsubstantiated performance claim' },
      { issue: 'MKT-2', cyc: 'cyc_2', comment: 'c-2', raw: 'Missing benchmark citation' },
      { issue: 'MKT-3', cyc: 'cyc_3', comment: 'c-3', raw: 'Missing GDPR opt-out consent' },
    ];

    for (const r of raws) {
      await repos.cycles.upsert({
        scopeId: scope.id,
        issueKey: r.issue,
        cycleNumber: 1,
        submittedAt: '2026-10-01T08:00:00Z',
        resolvedAt: '2026-10-01T16:00:00Z',
        outcome: 'returned',
      });
      await repos.objections.upsert({
        scopeId: scope.id,
        cycleId: r.cyc,
        issueKey: r.issue,
        commentId: r.comment,
        rawCategory: r.raw,
        paraphrase: `Paraphrase for ${r.raw}`,
        severity: 'high',
        evidenceNeeded: 'Attach supporting evidence.',
        promptVersion: EXTRACTION_PROMPT_VERSION,
      });
    }

    const stored = await repos.objections.listByScope(scope.id);
    const detPlans = canonicalizeDeterministic(stored);
    // The two claim/benchmark raw labels merge into 1 canonical category; privacy stays separate
    expect(detPlans).toHaveLength(2);

    const gateway = new LlmGateway(
      repos,
      makeProvider(async () => {
        throw new Error('kill switch active');
      })
    );

    const built = await buildPlaybookForScope(repos, gateway, scope.id);
    expect(built.usedFallback).toBe(true);
    expect(built.categories).toHaveLength(2);

    const read = await getPlaybookForScope(repos, scope.id);
    expect(read?.isEmpty).toBe(false);
    expect(read?.totalReturnedCycles).toBe(3);
    expect(read?.categories[0].returnedCycleCount).toBe(2);
    expect(read?.categories[0].meetsSupportThreshold).toBe(true);
    expect(read?.categories[0].exampleCitations).toHaveLength(2);
    expect(read?.categories[1].returnedCycleCount).toBe(1);
    expect(read?.categories[1].meetsSupportThreshold).toBe(false);
  });
});
