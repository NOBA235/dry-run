/**
 * Synthetic Ground-Truth Evaluation Harness for Extraction & Playbook Canonicalization.
 *
 * Generates a realistic multi-category dataset with planted objection categories at
 * known frequencies (plus phrasing variation and non-objection noise), runs the full
 * two-pass pipeline through LlmGateway + SpendLedgerRepository, and reports honest:
 *   - Planted category recovery rate (target >= 80%)
 *   - False / invented category rate
 *   - Per-category cycle frequency recall
 *   - P1 hallucinated citation rejection count
 *   - Exact evaluation cost from spend_ledger
 */

import type { ChatResponse, Prompt } from '@forge/llm';
import type { Repositories } from '../db/repositories';
import type { EligibleCycleComment } from './cycles';
import { extractCycleObjections } from './extraction';
import type { LlmGateway, LlmProviderAdapter } from './llm-gateway';
import { buildPlaybookForScope, getPlaybookForScope } from './playbook';

export interface PlantedCategorySpec {
  key: string;
  canonicalLabel: string;
  targetCycleCount: number;
  commentTemplates: string[];
  rawLabelVariants: string[];
}

export const PLANTED_GROUND_TRUTH: readonly PlantedCategorySpec[] = [
  {
    key: 'claim-substantiation',
    canonicalLabel: 'Missing comparative claim substantiation',
    targetCycleCount: 12,
    commentTemplates: [
      '[Legal Review Queue] Returned: Headline claims "fastest tool in the market" without a dated benchmark study attached.',
      '[Legal Review Queue] Returned: "Saves 60% of review time" performance claim needs the internal survey sample size and date.',
      '[Legal Review Queue] Returned: "100% zero-risk compliance" is an absolute guarantee we cannot substantiate.',
      '[Legal Review Queue] Returned: Case study cites "3x faster delivery" without signed customer quote confirmation.',
    ],
    rawLabelVariants: [
      'Unsubstantiated performance claim',
      'Missing benchmark citation',
      'Unverified superlative claim',
      'Missing comparative claim substantiation',
    ],
  },
  {
    key: 'legal-disclaimer',
    canonicalLabel: 'Missing required legal disclaimer or terms link',
    targetCycleCount: 10,
    commentTemplates: [
      '[Legal Review Queue] Returned: Footer omits the required promotional Terms & Conditions link and mailing address.',
      '[Legal Review Queue] Returned: Roadmap press release is missing our standard forward-looking safe-harbor paragraph.',
      '[Legal Review Queue] Returned: Calculator output needs an inline disclaimer that savings estimates are illustrative only.',
      '[Legal Review Queue] Returned: Destination landing page is missing the required results-vary footnote disclaimer.',
    ],
    rawLabelVariants: [
      'Missing legal disclaimer',
      'Missing terms and conditions link',
      'Missing safe-harbor footnote',
      'Missing required legal disclaimer or terms link',
    ],
  },
  {
    key: 'privacy-consent',
    canonicalLabel: 'Missing privacy notice or opt-out language',
    targetCycleCount: 8,
    commentTemplates: [
      '[Legal Review Queue] Returned: Lead form collects business email without linking our Privacy Notice.',
      '[Legal Review Queue] Returned: EU newsletter template pre-checks marketing opt-in; GDPR requires unchecked consent.',
      '[Legal Review Queue] Returned: Co-webinar registration shares emails with partner without third-party data sharing consent.',
      '[Legal Review Queue] Returned: Email campaign footer is missing the one-click unsubscribe link.',
    ],
    rawLabelVariants: [
      'Missing privacy policy link',
      'GDPR pre-checked consent box',
      'Missing unsubscribe / opt-out language',
      'Missing privacy notice or opt-out language',
    ],
  },
  {
    key: 'promo-eligibility',
    canonicalLabel: 'Unclear promotional offer dates or eligibility',
    targetCycleCount: 7,
    commentTemplates: [
      '[Legal Review Queue] Returned: "25% off annual plan" promo omits exact expiration date and timezone.',
      '[Legal Review Queue] Returned: Conference raffle flyer needs official sweepstakes rules and "No purchase necessary" notice.',
      '[Legal Review Queue] Returned: Referral gift card program must exclude public-sector employees and define qualified referrals.',
      '[Legal Review Queue] Returned: Discount code lacks new-customer-only eligibility restrictions and payout cap.',
    ],
    rawLabelVariants: [
      'Missing promo expiration dates',
      'Unclear sweepstakes eligibility rules',
      'Missing promotional exclusions',
      'Unclear promotional offer dates or eligibility',
    ],
  },
  {
    key: 'third-party-trademark',
    canonicalLabel: 'Unapproved third-party logo or trademark usage',
    targetCycleCount: 6,
    commentTemplates: [
      '[Legal Review Queue] Returned: Partner CloudCo logo appears on the banner without written co-branding approval.',
      '[Legal Review Queue] Returned: Closing slide includes customer logos without active marketing logo rights in their MSA.',
      '[Legal Review Queue] Returned: Competitor comparison page omits trademark attribution notice.',
      '[Legal Review Queue] Returned: Listing screenshots alter the partner icon aspect ratio without brand approval.',
    ],
    rawLabelVariants: [
      'Unapproved partner logo usage',
      'Missing trademark attribution',
      'Missing co-branding brand approval',
      'Unapproved third-party logo or trademark usage',
    ],
  },
  {
    key: 'security-residency',
    canonicalLabel: 'Missing security or data residency evidence',
    targetCycleCount: 5,
    commentTemplates: [
      '[Security Review Queue] Returned: Vendor sheet asserts EU data residency without attaching sub-processor DPA evidence.',
      '[Security Review Queue] Returned: Enterprise FAQ cites SOC 2 Type II compliance without linking current attestation report date.',
      '[Security Review Queue] Returned: New integration brief is missing an updated encryption & threat model review.',
    ],
    rawLabelVariants: [
      'Missing SOC2 evidence',
      'Missing data residency DPA',
      'Missing security encryption documentation',
      'Missing security or data residency evidence',
    ],
  },
];

const NOISE_COMMENTS = [
  '[Legal Review Queue] Taking a look now, will finish review today.',
  '[Legal Review Queue] Thanks for attaching the revised PDF! Checking updates.',
  '[Legal Review Queue] Looks complete — approved to publish.',
];

export interface SyntheticCycleItem {
  cycleId: string;
  issueKey: string;
  plantedCategoryKeys: string[];
  comments: EligibleCycleComment[];
}

export function buildSyntheticGroundTruthDataset(totalReturnedCycles = 36): SyntheticCycleItem[] {
  const cycles: SyntheticCycleItem[] = Array.from({ length: totalReturnedCycles }, (_, i) => {
    const issueKey = `EVAL-${101 + i}`;
    return {
      cycleId: `cyc_eval_${issueKey}_1`,
      issueKey,
      plantedCategoryKeys: [],
      comments: [],
    };
  });

  let commentSeq = 1;

  // Deterministically distribute each planted category across exact targetCycleCount cycles
  PLANTED_GROUND_TRUTH.forEach((spec, catIdx) => {
    for (let k = 0; k < spec.targetCycleCount; k++) {
      // Spread evenly with deterministic stride so cycles contain realistic 1-2 objections
      const cycleIdx = (catIdx * 5 + k * 3) % totalReturnedCycles;
      const target = cycles[cycleIdx];
      if (!target.plantedCategoryKeys.includes(spec.key)) {
        target.plantedCategoryKeys.push(spec.key);
        const template = spec.commentTemplates[k % spec.commentTemplates.length];
        target.comments.push({
          commentId: `evc-${commentSeq++}`,
          created: new Date(Date.parse('2026-10-01T10:00:00Z') + cycleIdx * 86_400_000).toISOString(),
          plainText: template,
        });
      }
    }
  });

  // Add non-objection noise comments to every 3rd cycle
  for (let i = 0; i < cycles.length; i += 3) {
    cycles[i].comments.push({
      commentId: `evc-noise-${i}`,
      created: new Date(Date.parse('2026-10-01T11:00:00Z') + i * 86_400_000).toISOString(),
      plainText: NOISE_COMMENTS[i % NOISE_COMMENTS.length],
    });
  }

  return cycles;
}

export interface CategoryEvalRow {
  plantedKey: string;
  plantedCycleCount: number;
  recovered: boolean;
  matchedCanonicalLabel: string | null;
  recoveredCycleCount: number;
  cycleOverlapJaccard: number;
}

export interface SyntheticEvalReport {
  mode: 'simulated_llm' | 'deterministic_fallback' | 'live_llm';
  totalReturnedCycles: number;
  plantedCategoryCount: number;
  recoveredCategoryCount: number;
  recoveryRatePct: number;
  canonicalCategoryCount: number;
  falseCategoryCount: number;
  falseCategoryRatePct: number;
  hallucinatedCitationsDropped: number;
  inventedCanonicalCategoriesDropped: number;
  retriesPerformed: number;
  cyclesSkippedAfterRetry: number;
  perCategory: CategoryEvalRow[];
  spendLedger: {
    totalUsd: number;
    completedCalls: number;
    inputTokens: number;
    outputTokens: number;
  };
}

/**
 * Simulates a realistic, imperfect Claude Haiku model for offline evaluation:
 *  - Emits varied free-text raw category names (so Pass 2 canonicalization must cluster them)
 *  - Injects malformed JSON on 2 cycles to test single-retry recovery
 *  - Injects 3 hallucinated comment_ids to verify 100% P1 rejection
 *  - Injects 1 invented canonical category in Pass 2 to verify 100% invented-category drop
 */
export function createSimulatedNoisyLlmProvider(): LlmProviderAdapter {
  let extractCalls = 0;
  const malformedTriggered = new Set<string>();

  return {
    async list() {
      return {
        models: [
          {
            model: 'claude-haiku-5-5',
            status: 'active',
            class: 'haiku',
            pricing: { inputCreditsPerMillionTokens: 5, outputCreditsPerMillionTokens: 5 },
          },
        ],
      };
    },
    async chat(prompt: Prompt): Promise<ChatResponse> {
      const systemText = String(prompt.messages[0]?.content ?? '');
      const userText = String(prompt.messages[1]?.content ?? '');

      // Pass 2: Canonicalization
      if (systemText.includes('Consolidate') || userText.includes('Consolidate these')) {
        const jsonMatch = userText.match(/\[[\s\S]*\]$/);
        const rawList = jsonMatch
          ? (JSON.parse(jsonMatch[0]) as Array<{ rawCategory: string }>)
          : [];

        const buckets = new Map<string, { spec: PlantedCategorySpec; raws: string[] }>();
        for (const item of rawList) {
          const matchedSpec = PLANTED_GROUND_TRUTH.find((spec) =>
            spec.rawLabelVariants.some((v) => v.toLowerCase() === item.rawCategory.toLowerCase())
          );
          if (!matchedSpec) continue;
          const b = buckets.get(matchedSpec.key) ?? { spec: matchedSpec, raws: [] };
          b.raws.push(item.rawCategory);
          buckets.set(matchedSpec.key, b);
        }

        const categories = [
          ...[...buckets.values()].map(({ spec, raws }) => ({
            slug: spec.key,
            label: spec.canonicalLabel,
            severity: 'high',
            fix_hint: `Address ${spec.canonicalLabel.toLowerCase()} before submitting.`,
            raw_categories: raws,
          })),
          // Deliberately inject 1 invented category with non-existent raw_categories to test P1/anti-invention guard
          {
            slug: 'invented-phantom-category',
            label: 'Invented Phantom Category',
            severity: 'low',
            fix_hint: 'Should be dropped by validator.',
            raw_categories: ['Completely Hallucinated Raw Label'],
          },
        ];

        return {
          choices: [
            {
              finish_reason: 'stop',
              message: { role: 'assistant', content: JSON.stringify({ categories }) },
            },
          ],
          usage: { input_tokens: 950, output_tokens: 420, total_tokens: 1370 },
        };
      }

      // Pass 1: Extraction
      extractCalls++;
      const issueMatch = userText.match(/on (EVAL-\d+)/);
      const issueKey = issueMatch?.[1] ?? `EVAL-?`;

      // Deliberately emit malformed JSON on first attempt for EVAL-102 and EVAL-104 (tests 1-retry recovery)
      if (
        (issueKey === 'EVAL-102' || issueKey === 'EVAL-104') &&
        !malformedTriggered.has(issueKey) &&
        prompt.messages.length === 2
      ) {
        malformedTriggered.add(issueKey);
        return {
          choices: [
            {
              finish_reason: 'stop',
              message: { role: 'assistant', content: '{ "objections": [ INVALID JSON' },
            },
          ],
          usage: { input_tokens: 320, output_tokens: 45, total_tokens: 365 },
        };
      }

      const jsonMatch = userText.match(/\[[\s\S]*\]$/);
      const comments = jsonMatch
        ? (JSON.parse(jsonMatch[0]) as Array<{ comment_id: string; text: string }>)
        : [];

      const objections: Array<Record<string, string>> = [];
      for (const c of comments) {
        for (const spec of PLANTED_GROUND_TRUTH) {
          if (spec.commentTemplates.includes(c.text)) {
            const variant = spec.rawLabelVariants[extractCalls % spec.rawLabelVariants.length];
            objections.push({
              category: variant,
              paraphrase: c.text.replace(/^\[[^\]]+\]\s*Returned:\s*/i, '').slice(0, 180),
              severity: 'high',
              evidence_needed: `Provide supporting evidence for ${spec.canonicalLabel.toLowerCase()}.`,
              comment_id: c.comment_id,
            });
          }
        }
      }

      // Deliberately inject hallucinated comment_id on 3 cycles to verify P1 drops 100% of them
      if (issueKey === 'EVAL-101' || issueKey === 'EVAL-106' || issueKey === 'EVAL-110') {
        objections.push({
          category: 'Hallucinated uncited warning',
          paraphrase: 'Model invented an objection without a real comment id.',
          severity: 'medium',
          evidence_needed: 'None',
          comment_id: 'fake-comment-99999',
        });
      }

      return {
        choices: [
          {
            finish_reason: 'stop',
            message: { role: 'assistant', content: JSON.stringify({ objections }) },
          },
        ],
        usage: {
          input_tokens: 280 + comments.length * 60,
          output_tokens: 70 + objections.length * 45,
          total_tokens: 350 + comments.length * 60 + objections.length * 45,
        },
      };
    },
  };
}

export async function runSyntheticEvaluation(
  repos: Repositories,
  gateway: LlmGateway,
  mode: SyntheticEvalReport['mode'] = 'simulated_llm'
): Promise<SyntheticEvalReport> {
  const scope = await repos.scopes.create({
    name: 'Synthetic Eval Scope',
    projectKey: 'EVAL',
    issueTypes: ['Task'],
    reviewQueueName: 'Legal & Security Review Queue',
    submittedStatus: 'In Review',
    returnedStatus: 'Changes Requested',
    approvedStatus: 'Approved',
  });

  const dataset = buildSyntheticGroundTruthDataset(36);

  let hallucinatedCitationsDropped = 0;
  let retriesPerformed = 0;
  let cyclesSkippedAfterRetry = 0;

  for (let i = 0; i < dataset.length; i++) {
    const item = dataset[i];
    const submittedAt = new Date(Date.parse('2026-10-01T08:00:00Z') + i * 86_400_000).toISOString();
    const resolvedAt = new Date(Date.parse('2026-10-01T16:00:00Z') + i * 86_400_000).toISOString();

    const savedCycle = await repos.cycles.upsert({
      scopeId: scope.id,
      issueKey: item.issueKey,
      cycleNumber: 1,
      submittedAt,
      resolvedAt,
      outcome: 'returned',
      isSample: false,
    });

    const outcome = await extractCycleObjections(repos, gateway, {
      scopeId: scope.id,
      cycleId: savedCycle.id,
      issueKey: item.issueKey,
      reviewQueueName: scope.reviewQueueName,
      comments: item.comments,
    });

    hallucinatedCitationsDropped += outcome.droppedInvalidCitation;
    if (outcome.retried) retriesPerformed++;
    if (outcome.status === 'skipped_invalid_output') cyclesSkippedAfterRetry++;
  }

  const playbookBuild = await buildPlaybookForScope(repos, gateway, scope.id);
  const playbookRead = await getPlaybookForScope(repos, scope.id);
  const storedObjections = await repos.objections.listByScope(scope.id);

  // Build ground-truth cycle sets by issueKey
  const plantedCyclesByKey = new Map<string, Set<string>>();
  for (const spec of PLANTED_GROUND_TRUTH) {
    const set = new Set<string>();
    for (const item of dataset) {
      if (item.plantedCategoryKeys.includes(spec.key)) set.add(item.issueKey);
    }
    plantedCyclesByKey.set(spec.key, set);
  }

  // Build recovered cycle sets per canonical category ID
  const recoveredIssuesByCatId = new Map<string, Set<string>>();
  for (const obj of storedObjections) {
    if (!obj.categoryId) continue;
    const set = recoveredIssuesByCatId.get(obj.categoryId) ?? new Set<string>();
    set.add(obj.issueKey);
    recoveredIssuesByCatId.set(obj.categoryId, set);
  }

  // Honest 1-to-1 greedy matching by cycle-set Jaccard overlap >= 0.5
  const canonicalCategories = playbookRead?.categories ?? [];
  const matchedCanonicalIds = new Set<string>();
  const perCategory: CategoryEvalRow[] = [];

  for (const spec of PLANTED_GROUND_TRUTH) {
    const gtSet = plantedCyclesByKey.get(spec.key) ?? new Set<string>();
    let bestCat: (typeof canonicalCategories)[number] | null = null;
    let bestJaccard = 0;

    for (const cat of canonicalCategories) {
      if (matchedCanonicalIds.has(cat.id)) continue;
      const recSet = recoveredIssuesByCatId.get(cat.id) ?? new Set<string>();
      let intersection = 0;
      for (const k of gtSet) {
        if (recSet.has(k)) intersection++;
      }
      const union = gtSet.size + recSet.size - intersection;
      const jaccard = union > 0 ? intersection / union : 0;
      if (jaccard > bestJaccard) {
        bestJaccard = jaccard;
        bestCat = cat;
      }
    }

    const recovered = bestCat !== null && bestJaccard >= 0.5;
    if (recovered && bestCat) {
      matchedCanonicalIds.add(bestCat.id);
    }

    perCategory.push({
      plantedKey: spec.key,
      plantedCycleCount: gtSet.size,
      recovered,
      matchedCanonicalLabel: recovered && bestCat ? bestCat.label : null,
      recoveredCycleCount: recovered && bestCat ? bestCat.returnedCycleCount : 0,
      cycleOverlapJaccard: Number(bestJaccard.toFixed(3)),
    });
  }

  const recoveredCategoryCount = perCategory.filter((r) => r.recovered).length;
  const falseCategoryCount = canonicalCategories.filter((c) => !matchedCanonicalIds.has(c.id)).length;
  const settings = await repos.settings.getOrCreateDefault();
  const spend = await repos.spendLedger.getSummary(settings, 100);

  return {
    mode,
    totalReturnedCycles: dataset.length,
    plantedCategoryCount: PLANTED_GROUND_TRUTH.length,
    recoveredCategoryCount,
    recoveryRatePct: Number(((recoveredCategoryCount / PLANTED_GROUND_TRUTH.length) * 100).toFixed(1)),
    canonicalCategoryCount: canonicalCategories.length,
    falseCategoryCount,
    falseCategoryRatePct:
      canonicalCategories.length > 0
        ? Number(((falseCategoryCount / canonicalCategories.length) * 100).toFixed(1))
        : 0,
    hallucinatedCitationsDropped,
    inventedCanonicalCategoriesDropped: playbookBuild.droppedInventedCategories,
    retriesPerformed,
    cyclesSkippedAfterRetry,
    perCategory,
    spendLedger: {
      totalUsd: spend.totalUsd,
      completedCalls: spend.totalCalls,
      inputTokens: spend.totalInputTokens,
      outputTokens: spend.totalOutputTokens,
    },
  };
}
