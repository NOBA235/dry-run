/**
 * Pass 1: Review Objection Extraction Engine (Principles P1, P4, P5).
 *
 * - Sends non-requester, non-restricted comments from a returned cycle through LlmGateway.
 * - Strictly validates JSON schema and verifies every comment_id exists in the input (P1).
 * - Drops any objection with an unverified/hallucinated comment_id.
 * - Retries at most ONCE on schema/JSON parse failure, then skips and logs safely.
 * - Falls back to deterministic keyword/pattern extraction when LlmGateway is capped/killed (P5).
 */

import type { Repositories } from '../db/repositories';
import type { EligibleCycleComment } from './cycles';
import type { LlmGateway } from './llm-gateway';
import { createLogger, sanitizeString } from './logger';
import {
  buildExtractionMessages,
  buildExtractionRepairMessages,
  EXTRACTION_PROMPT_VERSION,
} from './prompts';
import type { ObjectionRecord, Severity } from './types';

export interface VerifiedExtractedObjection {
  category: string;
  paraphrase: string;
  severity: Severity;
  evidenceNeeded: string;
  commentId: string;
}

export interface ExtractionParseResult {
  valid: boolean;
  parseError?: string;
  accepted: VerifiedExtractedObjection[];
  droppedInvalidCitation: number;
  droppedMalformed: number;
}

function stripCodeFences(raw: string): string {
  return raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

function normalizeSeverity(val: unknown): Severity {
  if (val === 'high' || val === 'medium' || val === 'low') return val;
  return 'medium';
}

/**
 * Pure parser + P1 citation enforcer.
 * Drops any objection whose comment_id is missing or not present in allowedCommentIds.
 */
export function parseAndVerifyExtractionOutput(
  rawText: string,
  allowedCommentIds: Set<string>
): ExtractionParseResult {
  const cleaned = stripCodeFences(rawText);
  if (!cleaned) {
    return {
      valid: false,
      parseError: 'Empty model output',
      accepted: [],
      droppedInvalidCitation: 0,
      droppedMalformed: 0,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    return {
      valid: false,
      parseError: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
      accepted: [],
      droppedInvalidCitation: 0,
      droppedMalformed: 0,
    };
  }

  const list = Array.isArray(parsed)
    ? parsed
    : typeof parsed === 'object' &&
        parsed !== null &&
        Array.isArray((parsed as { objections?: unknown }).objections)
      ? (parsed as { objections: unknown[] }).objections
      : null;

  if (!list) {
    return {
      valid: false,
      parseError: 'Expected JSON object with "objections" array',
      accepted: [],
      droppedInvalidCitation: 0,
      droppedMalformed: 0,
    };
  }

  const accepted: VerifiedExtractedObjection[] = [];
  const seenKey = new Set<string>();
  let droppedInvalidCitation = 0;
  let droppedMalformed = 0;

  for (const item of list) {
    if (typeof item !== 'object' || item === null) {
      droppedMalformed++;
      continue;
    }

    const rec = item as Record<string, unknown>;
    const commentId = typeof rec.comment_id === 'string' ? rec.comment_id.trim() : '';
    const category = typeof rec.category === 'string' ? rec.category.trim() : '';
    const paraphrase = typeof rec.paraphrase === 'string' ? sanitizeString(rec.paraphrase.trim()) : '';
    const evidenceNeeded =
      typeof rec.evidence_needed === 'string' ? sanitizeString(rec.evidence_needed.trim()) : '';

    if (!category || !paraphrase || !evidenceNeeded) {
      droppedMalformed++;
      continue;
    }

    // P1: No citation, no warning — verify exact comment_id exists in input
    if (!commentId || !allowedCommentIds.has(commentId)) {
      droppedInvalidCitation++;
      continue;
    }

    const dedupeKey = `${commentId}|${category.toLowerCase()}`;
    if (seenKey.has(dedupeKey)) continue;
    seenKey.add(dedupeKey);

    accepted.push({
      category: category.slice(0, 120),
      paraphrase: paraphrase.slice(0, 260),
      severity: normalizeSeverity(rec.severity),
      evidenceNeeded: evidenceNeeded.slice(0, 220),
      commentId,
    });
  }

  // If the model emitted items and EVERY single one was malformed (not merely uncited), fail schema so retry fires
  if (list.length > 0 && accepted.length === 0 && droppedMalformed === list.length) {
    return {
      valid: false,
      parseError: 'All returned objection entries failed required field validation',
      accepted: [],
      droppedInvalidCitation,
      droppedMalformed,
    };
  }

  return {
    valid: true,
    accepted,
    droppedInvalidCitation,
    droppedMalformed,
  };
}

interface DeterministicRule {
  category: string;
  severity: Severity;
  evidenceNeeded: string;
  pattern: RegExp;
}

const DETERMINISTIC_EXTRACTION_RULES: readonly DeterministicRule[] = [
  {
    category: 'Missing comparative claim substantiation',
    severity: 'high',
    evidenceNeeded: 'Attach dated benchmark study, survey sample size, or signed customer metric approval.',
    pattern: /(substantiat|benchmark|superlative|fastest|#1|100%|zero-risk|guarantee|metric|quote confirmation|performance claim|unverified claim)/i,
  },
  {
    category: 'Missing required legal disclaimer or terms link',
    severity: 'high',
    evidenceNeeded: 'Include required disclaimer copy, safe-harbor footnote, or link to current Terms & Conditions.',
    pattern: /(disclaimer|terms\s*&?\s*conditions|terms url|terms link|safe-harbor|forward-looking|footnote|mailing address|illustrative only)/i,
  },
  {
    category: 'Unapproved third-party logo or trademark usage',
    severity: 'medium',
    evidenceNeeded: 'Attach written partner brand approval or trademark attribution notice.',
    pattern: /(logo|trademark|co-branding|brand-usage|brand approval|msa.*logo|icon aspect ratio)/i,
  },
  {
    category: 'Missing privacy notice or opt-out language',
    severity: 'high',
    evidenceNeeded: 'Add Privacy Policy link, unchecked opt-in consent, or one-click unsubscribe wording.',
    pattern: /(privacy\s*(notice|policy)|opt-out|opt-in|unsubscribe|gdpr|consent|third-party.*data sharing|pre-check)/i,
  },
  {
    category: 'Unclear promotional offer dates or eligibility',
    severity: 'medium',
    evidenceNeeded: 'Specify exact offer start/end dates with timezone, eligible regions, and exclusions.',
    pattern: /(expir|end date|timezone|eligib|exclud|sweepstakes|no purchase necessary|payout cap|qualified.*referral|promo code)/i,
  },
  {
    category: 'Missing security or data residency evidence',
    severity: 'high',
    evidenceNeeded: 'Attach current SOC2/ISO certificate, DPA, or data-flow / residency documentation.',
    pattern: /(soc\s*2|iso\s*27001|penetration test|pen test|data residency|sub-?processor|encryption|dpa|threat model)/i,
  },
];

/**
 * Deterministic zero-LLM extraction fallback (P5).
 * Always cites real comment_ids from the input comments (P1).
 */
export function extractObjectionsDeterministic(
  comments: EligibleCycleComment[]
): VerifiedExtractedObjection[] {
  const results: VerifiedExtractedObjection[] = [];
  const seen = new Set<string>();

  for (const c of comments) {
    // Skip obvious approvals/acknowledgements
    if (/^\s*(\[[^\]]+\]\s*)?(approved|looks complete|lgtm|taking a look|thanks for)/i.test(c.plainText)) {
      continue;
    }

    for (const rule of DETERMINISTIC_EXTRACTION_RULES) {
      if (!rule.pattern.test(c.plainText)) continue;
      const key = `${c.commentId}|${rule.category.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const cleanParaphrase = sanitizeString(
        c.plainText.replace(/^\[[^\]]+\]\s*(returned(\s*\(round \d+\))?:\s*)?/i, '')
      ).slice(0, 220);

      results.push({
        category: rule.category,
        paraphrase: cleanParaphrase || rule.category,
        severity: rule.severity,
        evidenceNeeded: rule.evidenceNeeded,
        commentId: c.commentId,
      });
    }
  }

  return results;
}

export interface ExtractCycleInput {
  scopeId: string;
  cycleId: string;
  issueKey: string;
  reviewQueueName: string;
  comments: EligibleCycleComment[];
  isSample?: boolean;
}

export interface ExtractCycleOutcome {
  cycleId: string;
  issueKey: string;
  status: 'extracted' | 'fallback_extracted' | 'skipped_no_comments' | 'skipped_invalid_output';
  persisted: ObjectionRecord[];
  retried: boolean;
  droppedInvalidCitation: number;
  droppedMalformed: number;
  usedFallback: boolean;
  llmCostUsd: number;
}

export async function extractCycleObjections(
  repos: Repositories,
  gateway: LlmGateway,
  input: ExtractCycleInput
): Promise<ExtractCycleOutcome> {
  const logger = createLogger('extraction');

  if (input.comments.length === 0) {
    return {
      cycleId: input.cycleId,
      issueKey: input.issueKey,
      status: 'skipped_no_comments',
      persisted: [],
      retried: false,
      droppedInvalidCitation: 0,
      droppedMalformed: 0,
      usedFallback: false,
      llmCostUsd: 0,
    };
  }

  const allowedIds = new Set(input.comments.map((c) => c.commentId));
  const messages = buildExtractionMessages(input.issueKey, input.reviewQueueName, input.comments);
  let totalCostUsd = 0;

  // Attempt 1 through single cost-guarded gateway
  const firstCall = await gateway.call({
    purpose: 'extraction',
    scopeId: input.scopeId,
    messages,
    temperature: 0,
    maxCompletionTokens: 1200,
    fallback: () => extractObjectionsDeterministic(input.comments),
  });

  if (!firstCall.ok) {
    const fallbackItems = firstCall.fallbackResult ?? [];
    const persisted = await persistObjections(repos, input, fallbackItems, `${EXTRACTION_PROMPT_VERSION}-fallback`);
    logger.warn('extraction_used_deterministic_fallback', {
      scopeId: input.scopeId,
      cycleId: input.cycleId,
      blocked: firstCall.blocked,
      persistedCount: persisted.length,
    });
    return {
      cycleId: input.cycleId,
      issueKey: input.issueKey,
      status: 'fallback_extracted',
      persisted,
      retried: false,
      droppedInvalidCitation: 0,
      droppedMalformed: 0,
      usedFallback: true,
      llmCostUsd: 0,
    };
  }

  totalCostUsd += firstCall.estimatedUsd;
  let parsed = parseAndVerifyExtractionOutput(firstCall.text, allowedIds);
  let retried = false;

  // At most ONE retry on invalid JSON / schema failure, then skip and log
  if (!parsed.valid) {
    retried = true;
    logger.warn('extraction_schema_retry', {
      scopeId: input.scopeId,
      cycleId: input.cycleId,
      reason: parsed.parseError ?? 'schema_invalid',
    });

    const repairMessages = buildExtractionRepairMessages(
      messages,
      firstCall.text,
      parsed.parseError ?? 'Invalid JSON schema'
    );
    const retryCall = await gateway.call({
      purpose: 'extraction',
      scopeId: input.scopeId,
      messages: repairMessages,
      temperature: 0,
      maxCompletionTokens: 1200,
    });

    if (retryCall.ok) {
      totalCostUsd += retryCall.estimatedUsd;
      parsed = parseAndVerifyExtractionOutput(retryCall.text, allowedIds);
    } else {
      logger.warn('extraction_retry_unavailable_skipping', {
        scopeId: input.scopeId,
        cycleId: input.cycleId,
        blocked: retryCall.blocked,
      });
      return {
        cycleId: input.cycleId,
        issueKey: input.issueKey,
        status: 'skipped_invalid_output',
        persisted: [],
        retried: true,
        droppedInvalidCitation: parsed.droppedInvalidCitation,
        droppedMalformed: parsed.droppedMalformed,
        usedFallback: false,
        llmCostUsd: Number(totalCostUsd.toFixed(6)),
      };
    }
  }

  if (!parsed.valid) {
    logger.error('extraction_skipped_after_retry', {
      scopeId: input.scopeId,
      cycleId: input.cycleId,
      reason: parsed.parseError ?? 'invalid_output',
    });
    return {
      cycleId: input.cycleId,
      issueKey: input.issueKey,
      status: 'skipped_invalid_output',
      persisted: [],
      retried: true,
      droppedInvalidCitation: parsed.droppedInvalidCitation,
      droppedMalformed: parsed.droppedMalformed,
      usedFallback: false,
      llmCostUsd: Number(totalCostUsd.toFixed(6)),
    };
  }

  const persisted = await persistObjections(repos, input, parsed.accepted, EXTRACTION_PROMPT_VERSION);
  return {
    cycleId: input.cycleId,
    issueKey: input.issueKey,
    status: 'extracted',
    persisted,
    retried,
    droppedInvalidCitation: parsed.droppedInvalidCitation,
    droppedMalformed: parsed.droppedMalformed,
    usedFallback: false,
    llmCostUsd: Number(totalCostUsd.toFixed(6)),
  };
}

async function persistObjections(
  repos: Repositories,
  input: ExtractCycleInput,
  items: VerifiedExtractedObjection[],
  promptVersion: string
): Promise<ObjectionRecord[]> {
  const persisted: ObjectionRecord[] = [];
  for (const item of items) {
    const rec = await repos.objections.upsert({
      scopeId: input.scopeId,
      cycleId: input.cycleId,
      issueKey: input.issueKey,
      commentId: item.commentId,
      rawCategory: item.category,
      paraphrase: item.paraphrase,
      severity: item.severity,
      evidenceNeeded: item.evidenceNeeded,
      promptVersion,
      isSample: Boolean(input.isSample),
    });
    persisted.push(rec);
  }
  return persisted;
}
