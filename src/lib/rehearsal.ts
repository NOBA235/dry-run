/**
 * Pre-submit Rehearsal Engine (Principles P1, P2, P3, P5, P8, P9).
 *
 * Pipeline:
 *  1. Select top-K playbook categories with returnedCycleCount >= supportThreshold and >= 1 citation (P1).
 *  2. Check issue-version-hash cache in Forge SQL (checks table).
 *  3. Call Forge LLM once via single LlmGateway (rehearse-v1) OR run BM25/keyword deterministic fallback
 *     when capped/killed/errored (P5) or in zero-LLM sample mode (P9).
 *  4. Show ONLY "missing" categories, always citing verified past review comments (P1).
 *  5. Apply display-time permission masking (asUser visibility check — P2) even on cache hits.
 */

import { createHash } from 'node:crypto';
import type { Repositories } from '../db/repositories';
import type { LlmGateway } from './llm-gateway';
import { createLogger, sanitizeString } from './logger';
import { getPlaybookForScope } from './playbook';
import { buildRehearsalMessages, REHEARSAL_PROMPT_VERSION } from './prompts';
import type {
  PlaybookCategory,
  RehearsalCitationView,
  RehearsalMode,
  RehearsalObjectionItem,
  RehearsalResult,
  SubmissionInput,
} from './types';

export type AssessmentStatus = 'present' | 'missing' | 'unclear';

export interface CategoryAssessment {
  categorySlug: string;
  status: AssessmentStatus;
  quotedSnippet: string;
  reason: string;
}

/**
 * Display-time permission checker (P2).
 * Returns true if the currently viewing Jira user can view the cited issueKey (via asUser).
 */
export type CitationVisibilityChecker = (issueKey: string) => Promise<boolean>;

const BM25_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'our', 'are', 'was',
  'were', 'will', 'have', 'has', 'had', 'not', 'but', 'all', 'any', 'can', 'may', 'must',
  'should', 'needs', 'need', 'missing', 'unclear', 'required', 'unapproved', 'review', 'page',
]);

export function tokenizeForBm25(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9%\s-]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !BM25_STOPWORDS.has(t));
}

/**
 * Pure Okapi BM25 scorer ranking a submission query against category documents.
 */
export function scoreCategoriesBm25(
  submissionText: string,
  categories: PlaybookCategory[],
  k1 = 1.5,
  b = 0.75
): Map<string, number> {
  const scores = new Map<string, number>();
  if (categories.length === 0) return scores;

  const docs = categories.map((cat) => {
    const docText = [
      cat.label,
      cat.fixHint,
      ...cat.exampleCitations.map((c) => c.paraphrase),
    ].join(' ');
    const tokens = tokenizeForBm25(docText);
    const tf = new Map<string, number>();
    for (const tok of tokens) tf.set(tok, (tf.get(tok) ?? 0) + 1);
    return { slug: cat.slug, length: tokens.length, tf };
  });

  const avgdl = docs.reduce((sum, d) => sum + d.length, 0) / Math.max(1, docs.length);
  const df = new Map<string, number>();
  for (const d of docs) {
    for (const term of d.tf.keys()) {
      df.set(term, (df.get(term) ?? 0) + 1);
    }
  }

  const queryTerms = [...new Set(tokenizeForBm25(submissionText))];
  const N = docs.length;

  for (const doc of docs) {
    let score = 0;
    for (const q of queryTerms) {
      const freq = doc.tf.get(q) ?? 0;
      if (freq === 0) continue;
      const docFreq = df.get(q) ?? 0;
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      const denom = freq + k1 * (1 - b + b * (doc.length / Math.max(1, avgdl)));
      score += idf * ((freq * (k1 + 1)) / denom);
    }
    scores.set(doc.slug, Number(score.toFixed(4)));
  }

  return scores;
}

interface DomainRule {
  slugHint: RegExp;
  riskTrigger: RegExp;
  evidenceSatisfied: RegExp;
  missingReason: string;
}

const DETERMINISTIC_DOMAIN_RULES: readonly DomainRule[] = [
  {
    slugHint: /\b(claims?|substantiat|benchmark|superlative)/i,
    riskTrigger: /(fastest|#1|100%|zero-risk|zero-breach|guaranteed|\b\d+x\b|saves \d+|cut.*by \d+%|enterprise teams|bank-grade)/i,
    evidenceSatisfied: /(benchmark study|dated source|dated citation|signed customer quote|study sample size|finance sign-off|verified against|report quarter)/i,
    missingReason: 'Submission includes a comparative or quantitative claim without dated substantiation.',
  },
  {
    slugHint: /\b(disclaimer|terms|safe-harbor|footnote)/i,
    riskTrigger: /(promotional|discount|off annual|roadmap|calculator|press release|giveaway|raffle|referral|bundle|landing page|email blast|podcast|listing|microsite)/i,
    evidenceSatisfied: /(terms\s*&?\s*conditions|terms url|terms apply|legal footer|standard.*footer|safe-harbor|illustrative only|footnote disclaimer|billing footnote|license footer)/i,
    missingReason: 'Submission appears to be public campaign/promo material without a visible disclaimer or Terms link.',
  },
  {
    slugHint: /\b(trademark|logo|brand)/i,
    riskTrigger: /(logo|cloudco|finbank|competitorx|slack|microsoft teams|aws|iso badges|partner.*logos|customer logos|brand mark)/i,
    evidenceSatisfied: /(written.*approval|co-branding approval|brand-usage sign-off|trademark attribution|logo rights verified|standard brand review)/i,
    missingReason: 'Submission references third-party logos or trademarks without documented brand approval or attribution.',
  },
  {
    slugHint: /\b(privacy|consent|opt-out|gdpr|unsubscribe)/i,
    riskTrigger: /(signup form|lead-capture|registration form|email blast|newsletter|waitlist|hubspot form|email me|mailing list)/i,
    evidenceSatisfied: /(privacy policy|privacy notice|unsubscribe|opt-out|unchecked opt-in|gdpr.*footer|consent checkbox)/i,
    missingReason: 'Submission collects user emails or sends marketing mail without visible Privacy Notice or opt-out/consent copy.',
  },
  {
    slugHint: /\b(promo|eligib|sweepstakes|offer|discount)/i,
    riskTrigger: /(\d+%\s*(off|discount|bundle|savings)|giveaway|raffle|gift card|referral|promo(?:tional)? code|first \d+ upgrades)/i,
    evidenceSatisfied: /(expir.*date|timezone|utc|eligible regions|official sweepstakes rules|no purchase necessary|exclusion rules|qualified.*defined|valid through)/i,
    missingReason: 'Submission describes a promotional offer or incentive without explicit dates, timezone, or eligibility rules.',
  },
  {
    slugHint: /\b(security|residency|soc|dpa|compliance)/i,
    riskTrigger: /(soc\s*2|iso\s*27001|data residency|eu data|bank-grade|encryption|sub-?processor|audit)/i,
    evidenceSatisfied: /(attestation report|dpa attached|trust center link|threat model attached|soc\s*2 report date)/i,
    missingReason: 'Submission makes security or residency assurances without linked attestation or DPA evidence.',
  },
];

function extractMatchingSnippet(fullText: string, pattern?: RegExp): string {
  const trimmed = fullText.replace(/\s+/g, ' ').trim();
  if (!trimmed) return '(empty submission)';
  if (pattern) {
    const match = trimmed.match(pattern);
    if (match && match.index !== undefined) {
      const start = Math.max(0, match.index - 40);
      const end = Math.min(trimmed.length, match.index + match[0].length + 80);
      return sanitizeString(trimmed.slice(start, end));
    }
  }
  return sanitizeString(trimmed.slice(0, 140));
}

/**
 * Deterministic BM25 + trigger/evidence rehearsal fallback (P5).
 * Runs with ZERO LLM calls when budget cap is hit, kill switch is enabled, or in sample mode.
 */
export function rehearseDeterministic(
  submission: Pick<SubmissionInput, 'summary' | 'description' | 'linkedConfluenceText'>,
  categories: PlaybookCategory[]
): CategoryAssessment[] {
  const fullText = [
    submission.summary,
    submission.description,
    submission.linkedConfluenceText ?? '',
  ]
    .filter(Boolean)
    .join('\n');

  const bm25Scores = scoreCategoriesBm25(fullText, categories);
  const assessments: CategoryAssessment[] = [];

  for (const cat of categories) {
    const domainRule = DETERMINISTIC_DOMAIN_RULES.find(
      (r) => r.slugHint.test(cat.slug) || r.slugHint.test(cat.label)
    );

    if (domainRule) {
      const triggered = domainRule.riskTrigger.test(fullText);
      const satisfied = domainRule.evidenceSatisfied.test(fullText);

      if (triggered && !satisfied) {
        assessments.push({
          categorySlug: cat.slug,
          status: 'missing',
          quotedSnippet: extractMatchingSnippet(fullText, domainRule.riskTrigger),
          reason: domainRule.missingReason,
        });
      } else {
        assessments.push({
          categorySlug: cat.slug,
          status: 'present',
          quotedSnippet: extractMatchingSnippet(fullText, satisfied ? domainRule.evidenceSatisfied : undefined),
          reason: satisfied
            ? 'Supporting disclosure or evidence appears present in the draft.'
            : 'Category risk trigger not detected in draft.',
        });
      }
    } else {
      // Generic BM25 lexical fallback for arbitrary custom review playbooks
      const score = bm25Scores.get(cat.slug) ?? 0;
      const fixTokens = tokenizeForBm25(cat.fixHint);
      const submissionTokens = new Set(tokenizeForBm25(fullText));
      const fixCoverage =
        fixTokens.length > 0
          ? fixTokens.filter((t) => submissionTokens.has(t)).length / fixTokens.length
          : 0;

      if (score >= 0.8 && fixCoverage < 0.4) {
        assessments.push({
          categorySlug: cat.slug,
          status: 'missing',
          quotedSnippet: extractMatchingSnippet(fullText),
          reason: `Draft overlaps historically returned "${cat.label}" requests (BM25=${score.toFixed(2)}) without clear fix evidence.`,
        });
      } else {
        assessments.push({
          categorySlug: cat.slug,
          status: 'present',
          quotedSnippet: extractMatchingSnippet(fullText),
          reason: 'No strong gap signal detected via BM25 matching.',
        });
      }
    }
  }

  return assessments;
}

export function parseRehearsalOutput(
  rawText: string,
  allowedSlugs: Set<string>
): { valid: boolean; assessments: CategoryAssessment[]; error?: string } {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    return {
      valid: false,
      assessments: [],
      error: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const list =
    typeof parsed === 'object' &&
    parsed !== null &&
    Array.isArray((parsed as { assessments?: unknown }).assessments)
      ? (parsed as { assessments: unknown[] }).assessments
      : null;

  if (!list) {
    return { valid: false, assessments: [], error: 'Missing "assessments" array' };
  }

  const assessments: CategoryAssessment[] = [];
  const seen = new Set<string>();

  for (const item of list) {
    if (typeof item !== 'object' || item === null) continue;
    const rec = item as Record<string, unknown>;
    const slug = typeof rec.category_slug === 'string' ? rec.category_slug.trim() : '';
    const status = rec.status;
    if (!slug || !allowedSlugs.has(slug) || seen.has(slug)) continue;
    if (status !== 'present' && status !== 'missing' && status !== 'unclear') continue;

    seen.add(slug);
    assessments.push({
      categorySlug: slug,
      status,
      quotedSnippet: sanitizeString(typeof rec.quoted_snippet === 'string' ? rec.quoted_snippet : '').slice(0, 160),
      reason: sanitizeString(typeof rec.reason === 'string' ? rec.reason : '').slice(0, 220),
    });
  }

  if (assessments.length === 0) {
    return { valid: false, assessments: [], error: 'No valid category assessments returned' };
  }

  return { valid: true, assessments };
}

export function computeSubmissionVersionHash(params: {
  scopeId: string;
  playbookFingerprint: string;
  summary: string;
  description: string;
  linkedConfluenceText?: string | null;
  supportThreshold: number;
  topK: number;
  promptVersion: string;
}): string {
  const payload = JSON.stringify({
    s: params.scopeId,
    p: params.playbookFingerprint,
    sum: params.summary.trim(),
    desc: params.description.trim(),
    conf: (params.linkedConfluenceText ?? '').trim(),
    thr: params.supportThreshold,
    k: params.topK,
    pv: params.promptVersion,
  });
  return createHash('sha256').update(payload).digest('hex');
}

function buildPlaybookFingerprint(categories: PlaybookCategory[]): string {
  return createHash('sha256')
    .update(
      categories
        .map((c) => `${c.slug}:${c.returnedCycleCount}:${c.totalReturnedCycles}:${c.fixHint}`)
        .join('|')
    )
    .digest('hex')
    .slice(0, 16);
}

/**
 * Applies P2 display-time permission masking to every citation in a RehearsalResult.
 * Always executed at display time (including cache hits!) so restricted sources never leak text.
 */
export async function applyCitationVisibility(
  result: RehearsalResult,
  visibilityChecker?: CitationVisibilityChecker
): Promise<RehearsalResult> {
  if (!visibilityChecker) return result;

  const maskedItems: RehearsalObjectionItem[] = [];
  const cache = new Map<string, boolean>();

  for (const item of result.likelyObjections) {
    let restrictedCount = 0;
    const maskedCitations: RehearsalCitationView[] = [];

    for (const cit of item.citations) {
      if (cit.restricted || !cit.issueKey) {
        restrictedCount++;
        maskedCitations.push({
          restricted: true,
          issueKey: null,
          commentId: null,
          paraphrase: null,
        });
        continue;
      }

      let visible = cache.get(cit.issueKey);
      if (visible === undefined) {
        try {
          visible = await visibilityChecker(cit.issueKey);
        } catch {
          visible = false; // Fail closed on permission check error (P2)
        }
        cache.set(cit.issueKey, visible);
      }

      if (visible) {
        maskedCitations.push(cit);
      } else {
        restrictedCount++;
        maskedCitations.push({
          restricted: true,
          issueKey: null,
          commentId: null,
          paraphrase: null,
        });
      }
    }

    maskedItems.push({
      ...item,
      citations: maskedCitations,
      restrictedSourceCount: restrictedCount,
    });
  }

  return {
    ...result,
    likelyObjections: maskedItems,
  };
}

export interface RehearseOptions {
  supportThreshold?: number;
  topK?: number;
  bypassCache?: boolean;
  /** Display-time asUser permission check for citations (P2). */
  visibilityChecker?: CitationVisibilityChecker;
}

export async function rehearseSubmission(
  repos: Repositories,
  gateway: LlmGateway,
  submission: SubmissionInput,
  options: RehearseOptions = {}
): Promise<RehearsalResult> {
  const logger = createLogger('rehearsal');
  const playbook = await getPlaybookForScope(repos, submission.scopeId);
  const settings = await repos.settings.getOrCreateDefault();

  const supportThreshold = options.supportThreshold ?? settings.supportThreshold;
  const topK = options.topK ?? settings.topK;

  if (!playbook) {
    throw new Error(`Review scope not found: ${submission.scopeId}`);
  }

  // Only consider categories with enough support AND verified citations (P1)
  const supportedTopK = playbook.categories
    .filter((c) => c.returnedCycleCount >= supportThreshold && c.exampleCitations.length > 0)
    .slice(0, topK);

  const fingerprint = buildPlaybookFingerprint(supportedTopK);
  const versionHash = computeSubmissionVersionHash({
    scopeId: submission.scopeId,
    playbookFingerprint: fingerprint,
    summary: submission.summary,
    description: submission.description,
    linkedConfluenceText: submission.linkedConfluenceText,
    supportThreshold,
    topK,
    promptVersion: REHEARSAL_PROMPT_VERSION,
  });

  if (supportedTopK.length === 0) {
    return {
      status: 'no_playbook',
      scopeId: submission.scopeId,
      scopeName: playbook.scope.name,
      issueKey: submission.issueKey,
      issueVersionHash: versionHash,
      mode: playbook.isSampleData ? 'sample_precomputed' : 'deterministic_fallback',
      cacheHit: false,
      isSampleData: playbook.isSampleData,
      supportThreshold,
      topK,
      checkedCategoryCount: 0,
      likelyObjections: [],
      llmCostUsd: 0,
      fallbackNotice: null,
      promptVersion: REHEARSAL_PROMPT_VERSION,
      checkedAt: new Date().toISOString(),
    };
  }

  // 1. Check version-hash cache first
  if (!options.bypassCache) {
    const cached = await repos.checks.getByHash(submission.scopeId, submission.issueKey, versionHash);
    if (cached) {
      try {
        const parsed = JSON.parse(cached.resultJson) as RehearsalResult;
        const withCacheFlag: RehearsalResult = {
          ...parsed,
          cacheHit: true,
          llmCostUsd: 0,
        };
        return applyCitationVisibility(withCacheFlag, options.visibilityChecker);
      } catch {
        // Ignore corrupted cache entry and recompute
      }
    }
  }

  // 2. Run assessment: zero-LLM for sample scopes (P9) OR single LLM gateway call with BM25 fallback (P5)
  let assessments: CategoryAssessment[] = [];
  let mode: RehearsalMode = 'llm';
  let llmCostUsd = 0;
  let fallbackNotice: string | null = null;

  if (playbook.isSampleData) {
    assessments = rehearseDeterministic(submission, supportedTopK);
    mode = 'sample_precomputed';
    fallbackNotice = 'Sample data mode: zero Forge LLM calls used.';
  } else {
    const allowedSlugs = new Set(supportedTopK.map((c) => c.slug));
    const promptCategories = supportedTopK.map((c) => ({
      slug: c.slug,
      label: c.label,
      fixHint: c.fixHint,
      returnedCycleCount: c.returnedCycleCount,
      totalReturnedCycles: c.totalReturnedCycles,
    }));

    const call = await gateway.call({
      purpose: 'rehearsal',
      scopeId: submission.scopeId,
      messages: buildRehearsalMessages(playbook.scope.reviewQueueName, submission, promptCategories),
      temperature: 0,
      maxCompletionTokens: 900,
      fallback: () => rehearseDeterministic(submission, supportedTopK),
    });

    if (!call.ok) {
      assessments = call.fallbackResult ?? rehearseDeterministic(submission, supportedTopK);
      mode = 'deterministic_fallback';
      fallbackNotice = call.blocked
        ? call.message
        : 'Forge LLM unavailable; showing deterministic keyword/BM25 match results.';
    } else {
      llmCostUsd = call.estimatedUsd;
      const parsed = parseRehearsalOutput(call.text, allowedSlugs);
      if (!parsed.valid) {
        logger.warn('rehearsal_invalid_llm_output_fallback', {
          scopeId: submission.scopeId,
          issueKey: submission.issueKey,
          error: parsed.error ?? 'invalid_output',
        });
        assessments = rehearseDeterministic(submission, supportedTopK);
        mode = 'deterministic_fallback';
        fallbackNotice = 'Model output failed schema check; showing deterministic BM25 match results.';
      } else {
        assessments = parsed.assessments;
        mode = 'llm';
      }
    }
  }

  // 3. Keep ONLY "missing" categories, always backed by verified citations (P1)
  const categoryBySlug = new Map(supportedTopK.map((c) => [c.slug, c]));
  const likelyObjections: RehearsalObjectionItem[] = [];

  for (const a of assessments) {
    if (a.status !== 'missing') continue;
    const cat = categoryBySlug.get(a.categorySlug);
    if (!cat || cat.exampleCitations.length === 0) continue; // P1: no citation, no warning

    const denom = Math.max(cat.totalReturnedCycles, cat.returnedCycleCount);
    likelyObjections.push({
      categorySlug: cat.slug,
      label: cat.label,
      severity: cat.severity,
      returnedCycleCount: cat.returnedCycleCount,
      totalReturnedCycles: denom,
      countText: `Returned in ${cat.returnedCycleCount} of ${denom} similar requests`,
      fixHint: cat.fixHint,
      quotedSnippet: a.quotedSnippet,
      reason: a.reason,
      citations: cat.exampleCitations.map((c) => ({
        restricted: false,
        issueKey: c.issueKey,
        commentId: c.commentId,
        paraphrase: c.paraphrase,
      })),
      restrictedSourceCount: 0,
    });
  }

  // Rank by frequency DESC
  likelyObjections.sort((a, b) => b.returnedCycleCount - a.returnedCycleCount);

  const result: RehearsalResult = {
    status: 'ok',
    scopeId: submission.scopeId,
    scopeName: playbook.scope.name,
    issueKey: submission.issueKey,
    issueVersionHash: versionHash,
    mode,
    cacheHit: false,
    isSampleData: playbook.isSampleData,
    supportThreshold,
    topK,
    checkedCategoryCount: supportedTopK.length,
    likelyObjections,
    llmCostUsd: Number(llmCostUsd.toFixed(6)),
    fallbackNotice,
    promptVersion: REHEARSAL_PROMPT_VERSION,
    checkedAt: new Date().toISOString(),
  };

  // Persist unmasked check result (IDs & paraphrases only, no raw comment text) into version-hash cache
  await repos.checks.upsert({
    scopeId: submission.scopeId,
    issueKey: submission.issueKey,
    issueVersionHash: versionHash,
    mode,
    resultJson: JSON.stringify(result),
    llmCostUsd: result.llmCostUsd,
  });

  logger.info('rehearsal_completed', {
    scopeId: submission.scopeId,
    issueKey: submission.issueKey,
    mode,
    flaggedCount: likelyObjections.length,
    llmCostUsd: result.llmCostUsd,
  });

  // Always apply P2 display-time permission masking before returning to caller
  return applyCitationVisibility(result, options.visibilityChecker);
}
