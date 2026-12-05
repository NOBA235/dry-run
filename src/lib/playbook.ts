/**
 * Pass 2: Playbook Canonicalization, Storage & Read API.
 *
 * Consolidates free-text raw objection categories into a small, readable set of
 * per-scope canonical categories with exact returned-cycle counts and 2-3 verified
 * citations (issueKey + commentId).
 *
 * Invariants:
 *  - Zero invented categories: every canonical category MUST map to >= 1 real extracted raw category.
 *  - Every canonical category carries verified citations from persisted objections (P1).
 *  - Deterministic lexical clustering fallback runs automatically when LLM is capped/killed (P5).
 */

import type { Repositories } from '../db/repositories';
import type { LlmGateway } from './llm-gateway';
import { createLogger, sanitizeString } from './logger';
import {
  buildCanonicalizationMessages,
  CANONICALIZATION_PROMPT_VERSION,
  type RawCategorySummary,
} from './prompts';
import type {
  CitationRef,
  ObjectionRecord,
  PlaybookCategory,
  PlaybookReadResult,
  Severity,
} from './types';

export interface CanonicalGroupPlan {
  slug: string;
  label: string;
  severity: Severity;
  fixHint: string;
  rawCategories: string[];
}

const STOPWORDS = new Set([
  'missing',
  'lack',
  'lacking',
  'no',
  'not',
  'without',
  'unclear',
  'unapproved',
  'required',
  'the',
  'a',
  'an',
  'of',
  'for',
  'or',
  'and',
  'in',
  'on',
  'to',
  'with',
  'needs',
  'needed',
  'issue',
  'objection',
  'review',
]);

const SYNONYM_MAP: Record<string, string> = {
  claims: 'claim',
  superlative: 'claim',
  superlatives: 'claim',
  benchmark: 'substantiation',
  benchmarks: 'substantiation',
  citation: 'substantiation',
  citations: 'substantiation',
  unsubstantiated: 'substantiation',
  evidence: 'substantiation',
  proof: 'substantiation',
  disclaimers: 'disclaimer',
  footnotes: 'disclaimer',
  footnote: 'disclaimer',
  safeharbor: 'disclaimer',
  harbor: 'disclaimer',
  terms: 'disclaimer',
  logos: 'trademark',
  logo: 'trademark',
  branding: 'trademark',
  cobranding: 'trademark',
  trademarks: 'trademark',
  brand: 'trademark',
  gdpr: 'privacy',
  consent: 'privacy',
  optout: 'privacy',
  optin: 'privacy',
  unsubscribe: 'privacy',
  promotional: 'promo',
  promotion: 'promo',
  discount: 'promo',
  sweepstakes: 'promo',
  giveaway: 'promo',
  referral: 'promo',
  expiry: 'eligibility',
  expiration: 'eligibility',
  dates: 'eligibility',
  exclusions: 'eligibility',
  soc2: 'security',
  iso: 'security',
  residency: 'security',
  encryption: 'security',
  dpa: 'security',
  pentest: 'security',
};

export function toSlug(label: string): string {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return slug || 'review-objection';
}

export function tokenizeCategory(text: string): Set<string> {
  const cleaned = text
    .toLowerCase()
    .replace(/opt-out/g, 'optout')
    .replace(/opt-in/g, 'optin')
    .replace(/safe-harbor/g, 'safeharbor')
    .replace(/co-branding/g, 'cobranding')
    .replace(/soc\s*2/g, 'soc2')
    .replace(/pen\s*test/g, 'pentest')
    .replace(/[^a-z0-9\s]+/g, ' ');

  const tokens = new Set<string>();
  for (const raw of cleaned.split(/\s+/)) {
    if (!raw || raw.length < 2 || STOPWORDS.has(raw)) continue;
    tokens.add(SYNONYM_MAP[raw] ?? raw);
  }
  return tokens;
}

export function overlapSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const tok of a) {
    if (b.has(tok)) intersection++;
  }
  const minSize = Math.min(a.size, b.size);
  return minSize === 0 ? 0 : intersection / minSize;
}

export function summarizeRawCategories(objections: ObjectionRecord[]): RawCategorySummary[] {
  const byRaw = new Map<
    string,
    { count: number; paraphrases: string[]; evidence: string[] }
  >();

  for (const obj of objections) {
    const key = obj.rawCategory.trim();
    const bucket = byRaw.get(key) ?? { count: 0, paraphrases: [], evidence: [] };
    bucket.count++;
    if (bucket.paraphrases.length < 3 && !bucket.paraphrases.includes(obj.paraphrase)) {
      bucket.paraphrases.push(obj.paraphrase);
    }
    if (bucket.evidence.length < 3 && !bucket.evidence.includes(obj.evidenceNeeded)) {
      bucket.evidence.push(obj.evidenceNeeded);
    }
    byRaw.set(key, bucket);
  }

  return [...byRaw.entries()]
    .map(([rawCategory, data]) => ({
      rawCategory,
      count: data.count,
      sampleParaphrases: data.paraphrases,
      sampleEvidenceNeeded: data.evidence,
    }))
    .sort((a, b) => b.count - a.count || a.rawCategory.localeCompare(b.rawCategory));
}

function highestSeverity(severities: Severity[]): Severity {
  if (severities.includes('high')) return 'high';
  if (severities.includes('medium')) return 'medium';
  return 'low';
}

/**
 * Pure deterministic lexical/synonym clustering fallback (used when LLM is capped/killed
 * or fails JSON validation). Never invents categories absent from input objections.
 */
export function canonicalizeDeterministic(objections: ObjectionRecord[]): CanonicalGroupPlan[] {
  const summaries = summarizeRawCategories(objections);
  const byRawRecords = new Map<string, ObjectionRecord[]>();
  for (const obj of objections) {
    const k = obj.rawCategory.trim();
    const list = byRawRecords.get(k) ?? [];
    list.push(obj);
    byRawRecords.set(k, list);
  }

  const clusters: Array<{
    label: string;
    tokens: Set<string>;
    rawCategories: string[];
    severities: Severity[];
    evidenceHints: string[];
  }> = [];

  for (const item of summaries) {
    const itemTokens = tokenizeCategory(item.rawCategory);
    const recs = byRawRecords.get(item.rawCategory) ?? [];
    const sev = highestSeverity(recs.map((r) => r.severity));

    let bestCluster: (typeof clusters)[number] | null = null;
    let bestScore = 0;

    for (const cluster of clusters) {
      const score = overlapSimilarity(itemTokens, cluster.tokens);
      // Merge when normalized semantic token overlap >= 0.5 (shares core domain concept)
      if (score >= 0.5 && score > bestScore) {
        bestScore = score;
        bestCluster = cluster;
      }
    }

    if (bestCluster) {
      bestCluster.rawCategories.push(item.rawCategory);
      bestCluster.severities.push(sev);
      if (item.sampleEvidenceNeeded[0]) bestCluster.evidenceHints.push(item.sampleEvidenceNeeded[0]);
      for (const t of itemTokens) bestCluster.tokens.add(t);
    } else {
      clusters.push({
        label: item.rawCategory,
        tokens: new Set(itemTokens),
        rawCategories: [item.rawCategory],
        severities: [sev],
        evidenceHints: item.sampleEvidenceNeeded.slice(0, 1),
      });
    }
  }

  const usedSlugs = new Set<string>();
  return clusters.map((c) => {
    let slug = toSlug(c.label);
    let suffix = 2;
    while (usedSlugs.has(slug)) {
      slug = `${toSlug(c.label)}-${suffix++}`;
    }
    usedSlugs.add(slug);

    return {
      slug,
      label: c.label.slice(0, 140),
      severity: highestSeverity(c.severities),
      fixHint: sanitizeString(
        c.evidenceHints[0] ?? `Address "${c.label}" with supporting evidence before submitting.`
      ).slice(0, 280),
      rawCategories: c.rawCategories,
    };
  });
}

/**
 * Parses and strictly validates Pass 2 LLM canonicalization JSON.
 * Drops any invented canonical category that maps to zero real rawCategories.
 */
export function parseCanonicalizationOutput(
  rawText: string,
  validRawCategories: Set<string>
): { valid: boolean; plans: CanonicalGroupPlan[]; droppedInvented: number; error?: string } {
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
      plans: [],
      droppedInvented: 0,
      error: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const list =
    typeof parsed === 'object' &&
    parsed !== null &&
    Array.isArray((parsed as { categories?: unknown }).categories)
      ? (parsed as { categories: unknown[] }).categories
      : null;

  if (!list) {
    return { valid: false, plans: [], droppedInvented: 0, error: 'Missing "categories" array' };
  }

  // Case-insensitive lookup back to exact raw category strings
  const lowerToExact = new Map<string, string>();
  for (const raw of validRawCategories) {
    lowerToExact.set(raw.toLowerCase(), raw);
  }

  const plans: CanonicalGroupPlan[] = [];
  const assignedRaw = new Set<string>();
  const usedSlugs = new Set<string>();
  let droppedInvented = 0;

  for (const item of list) {
    if (typeof item !== 'object' || item === null) continue;
    const rec = item as Record<string, unknown>;
    const label = typeof rec.label === 'string' ? rec.label.trim() : '';
    const fixHint = typeof rec.fix_hint === 'string' ? sanitizeString(rec.fix_hint.trim()) : '';
    const severity: Severity =
      rec.severity === 'high' || rec.severity === 'medium' || rec.severity === 'low'
        ? rec.severity
        : 'medium';

    const rawList = Array.isArray(rec.raw_categories) ? rec.raw_categories : [];
    const matchedRaws: string[] = [];
    for (const r of rawList) {
      if (typeof r !== 'string') continue;
      const exact = lowerToExact.get(r.trim().toLowerCase());
      if (exact && !assignedRaw.has(exact)) {
        matchedRaws.push(exact);
        assignedRaw.add(exact);
      }
    }

    // Zero invented categories: drop anything without at least 1 real raw category
    if (!label || matchedRaws.length === 0) {
      droppedInvented++;
      continue;
    }

    const baseSlug = toSlug(typeof rec.slug === 'string' && rec.slug.trim() ? rec.slug : label);
    let slug = baseSlug;
    let suffix = 2;
    while (usedSlugs.has(slug)) {
      slug = `${baseSlug}-${suffix++}`;
    }
    usedSlugs.add(slug);

    plans.push({
      slug,
      label: label.slice(0, 140),
      severity,
      fixHint: (fixHint || `Address "${label}" before submitting for review.`).slice(0, 280),
      rawCategories: matchedRaws,
    });
  }

  if (plans.length === 0) {
    return {
      valid: false,
      plans: [],
      droppedInvented,
      error: 'No valid canonical categories mapped to real extracted raw categories',
    };
  }

  return { valid: true, plans, droppedInvented };
}

export interface BuildPlaybookOutcome {
  scopeId: string;
  promptVersion: string;
  categories: PlaybookCategory[];
  totalReturnedCycles: number;
  usedFallback: boolean;
  droppedInventedCategories: number;
  llmCostUsd: number;
}

/**
 * Runs Pass 2 canonicalization over all stored objections for a scope, persists the
 * resulting canonical playbook categories with 2-3 verified citations each, and links
 * objections.category_id back to the canonical categories.
 */
export async function buildPlaybookForScope(
  repos: Repositories,
  gateway: LlmGateway,
  scopeId: string
): Promise<BuildPlaybookOutcome> {
  const logger = createLogger('playbook');
  const scope = await repos.scopes.getById(scopeId);
  if (!scope) {
    throw new Error(`Scope not found: ${scopeId}`);
  }

  const cycles = await repos.cycles.listByScope(scopeId);
  const totalReturnedCycles = cycles.filter((c) => c.outcome === 'returned').length;
  const objections = await repos.objections.listByScope(scopeId);

  if (objections.length === 0) {
    await repos.categories.deleteByScope(scopeId);
    return {
      scopeId,
      promptVersion: CANONICALIZATION_PROMPT_VERSION,
      categories: [],
      totalReturnedCycles,
      usedFallback: false,
      droppedInventedCategories: 0,
      llmCostUsd: 0,
    };
  }

  const summaries = summarizeRawCategories(objections);
  const validRawSet = new Set(summaries.map((s) => s.rawCategory));
  const settings = await repos.settings.getOrCreateDefault();

  let plans: CanonicalGroupPlan[] = [];
  let usedFallback = false;
  let droppedInventedCategories = 0;
  let llmCostUsd = 0;

  const llmCall = await gateway.call({
    purpose: 'canonicalization',
    scopeId,
    model: settings.clusteringModel,
    messages: buildCanonicalizationMessages(scope.reviewQueueName, summaries),
    temperature: 0,
    maxCompletionTokens: 1500,
    fallback: () => canonicalizeDeterministic(objections),
  });

  if (!llmCall.ok) {
    plans = llmCall.fallbackResult ?? canonicalizeDeterministic(objections);
    usedFallback = true;
  } else {
    llmCostUsd = llmCall.estimatedUsd;
    const parsed = parseCanonicalizationOutput(llmCall.text, validRawSet);
    droppedInventedCategories = parsed.droppedInvented;

    if (!parsed.valid) {
      logger.warn('canonicalization_invalid_output_using_fallback', {
        scopeId,
        error: parsed.error ?? 'invalid_output',
      });
      plans = canonicalizeDeterministic(objections);
      usedFallback = true;
    } else {
      plans = parsed.plans;
      // Ensure any real raw categories omitted by the LLM are still merged/kept deterministically
      const covered = new Set(plans.flatMap((p) => p.rawCategories));
      const uncoveredObjections = objections.filter((o) => !covered.has(o.rawCategory.trim()));
      if (uncoveredObjections.length > 0) {
        const extraPlans = canonicalizeDeterministic(uncoveredObjections);
        const existingSlugs = new Set(plans.map((p) => p.slug));
        for (const ep of extraPlans) {
          let slug = ep.slug;
          let i = 2;
          while (existingSlugs.has(slug)) slug = `${ep.slug}-${i++}`;
          existingSlugs.add(slug);
          plans.push({ ...ep, slug });
        }
      }
    }
  }

  // Replace previous canonical snapshot cleanly and compute exact per-category counts & citations
  await repos.categories.deleteByScope(scopeId);
  const persistedCategories: PlaybookCategory[] = [];

  for (const plan of plans) {
    const rawSet = new Set(plan.rawCategories.map((r) => r.toLowerCase()));
    const matchingObjections = objections.filter((o) =>
      rawSet.has(o.rawCategory.trim().toLowerCase())
    );
    if (matchingObjections.length === 0) continue;

    // Distinct returned cycles count
    const distinctCycles = new Set(matchingObjections.map((o) => o.cycleId));

    // Up to 3 distinct (issueKey, commentId) verified citations (P1)
    const citations: CitationRef[] = [];
    const seenCit = new Set<string>();
    for (const obj of matchingObjections) {
      const citKey = `${obj.issueKey}#${obj.commentId}`;
      if (seenCit.has(citKey)) continue;
      seenCit.add(citKey);
      citations.push({
        issueKey: obj.issueKey,
        commentId: obj.commentId,
        paraphrase: obj.paraphrase,
      });
      if (citations.length >= 3) break;
    }

    // P1: never persist a category with zero citations
    if (citations.length === 0) continue;

    const saved = await repos.categories.upsert({
      scopeId,
      slug: plan.slug,
      label: plan.label,
      severity: plan.severity,
      fixHint: plan.fixHint,
      returnedCycleCount: distinctCycles.size,
      totalReturnedCycles: Math.max(totalReturnedCycles, distinctCycles.size),
      exampleCitations: citations,
      isSample: scope.isSample,
    });

    for (const obj of matchingObjections) {
      await repos.objections.updateCategoryId(obj.id, saved.id);
    }

    persistedCategories.push(saved);
  }

  persistedCategories.sort((a, b) => b.returnedCycleCount - a.returnedCycleCount);

  logger.info('playbook_built', {
    scopeId,
    categoryCount: persistedCategories.length,
    totalReturnedCycles,
    usedFallback,
    droppedInventedCategories,
  });

  return {
    scopeId,
    promptVersion: CANONICALIZATION_PROMPT_VERSION,
    categories: persistedCategories,
    totalReturnedCycles,
    usedFallback,
    droppedInventedCategories,
    llmCostUsd: Number(llmCostUsd.toFixed(6)),
  };
}

/**
 * Playbook Read API for UI surfaces, Rehearsal Engine, Rovo Agent, and MCP tools.
 */
export async function getPlaybookForScope(
  repos: Repositories,
  scopeId: string
): Promise<PlaybookReadResult | null> {
  const scope = await repos.scopes.getById(scopeId);
  if (!scope) return null;

  const settings = await repos.settings.getOrCreateDefault();
  const categories = await repos.categories.listByScope(scopeId);
  const cycles = await repos.cycles.listByScope(scopeId);
  const returnedFromCycles = cycles.filter((c) => c.outcome === 'returned').length;
  const maxCatDenominator = categories.reduce((m, c) => Math.max(m, c.totalReturnedCycles), 0);
  const totalReturnedCycles = Math.max(returnedFromCycles, maxCatDenominator);

  const enriched = categories
    .filter((c) => c.exampleCitations.length > 0) // P1 guard on read too
    .map((c) => {
      const denom = Math.max(1, c.totalReturnedCycles || totalReturnedCycles);
      return {
        ...c,
        meetsSupportThreshold: c.returnedCycleCount >= settings.supportThreshold,
        returnRatePct: Math.round((c.returnedCycleCount / denom) * 100),
      };
    });

  return {
    scope,
    totalReturnedCycles,
    supportThreshold: settings.supportThreshold,
    isSampleData: scope.isSample,
    isEmpty: enriched.length === 0,
    categories: enriched,
  };
}
