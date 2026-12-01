/**
 * S1 — Tiny spend meter + strict P1 citation & schema validator.
 *
 * Verified Forge LLM billing math (developer.atlassian.com, 2026-12-01):
 *   Input credit  = $0.10 / credit
 *   Output credit = $0.50 / credit
 *   claude-haiku-5-5:          5 input / 5 output credits per 1M tokens  => $0.50 / $2.50 per 1M
 *   claude-haiku-4-5-20251001: 10 input / 10 output credits per 1M tokens => $1.00 / $5.00 per 1M
 *   claude-sonnet-4-5-20250929 (deprecated): 30 / 30 credits => $3.00 / $15.00 per 1M
 */

export const CREDIT_USD = {
  input: 0.1,
  output: 0.5,
} as const;

export interface ModelCreditRates {
  inputCreditsPer1M: number;
  outputCreditsPer1M: number;
}

export const KNOWN_MODEL_RATES: Record<string, ModelCreditRates> = {
  'claude-haiku-5-5': { inputCreditsPer1M: 5, outputCreditsPer1M: 5 },
  'claude-haiku-4-5-20251001': { inputCreditsPer1M: 10, outputCreditsPer1M: 10 },
  // Conservative planning rates for Sonnet variants until live list() returns exact numbers
  'claude-sonnet-4-6': { inputCreditsPer1M: 30, outputCreditsPer1M: 30 },
  'claude-sonnet-5': { inputCreditsPer1M: 30, outputCreditsPer1M: 30 },
  'claude-sonnet-5-5': { inputCreditsPer1M: 30, outputCreditsPer1M: 30 },
};

export interface SpendEntry {
  model: string;
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number;
  timestamp: string;
}

export function estimateCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number,
  rateOverride?: ModelCreditRates
): number {
  const rates = rateOverride ?? KNOWN_MODEL_RATES[model] ?? { inputCreditsPer1M: 30, outputCreditsPer1M: 30 };
  const inputCredits = (inputTokens / 1_000_000) * rates.inputCreditsPer1M;
  const outputCredits = (outputTokens / 1_000_000) * rates.outputCreditsPer1M;
  return Number((inputCredits * CREDIT_USD.input + outputCredits * CREDIT_USD.output).toFixed(6));
}

export class SpikeSpendMeter {
  private entries: SpendEntry[] = [];
  private killed = false;

  constructor(private readonly capUsd: number = 15.0) {}

  setKillSwitch(enabled: boolean): void {
    this.killed = enabled;
  }

  getTotalUsd(): number {
    return Number(this.entries.reduce((sum, e) => sum + e.estimatedUsd, 0).toFixed(6));
  }

  canSpend(estimatedNextUsd = 0): { allowed: boolean; reason?: string } {
    if (this.killed) {
      return { allowed: false, reason: 'LLM kill switch is enabled.' };
    }
    if (this.getTotalUsd() + estimatedNextUsd > this.capUsd) {
      return {
        allowed: false,
        reason: `Budget cap reached ($${this.getTotalUsd().toFixed(4)} / $${this.capUsd.toFixed(2)}).`,
      };
    }
    return { allowed: true };
  }

  record(model: string, inputTokens: number, outputTokens: number, rateOverride?: ModelCreditRates): SpendEntry {
    const entry: SpendEntry = {
      model,
      inputTokens,
      outputTokens,
      estimatedUsd: estimateCostUsd(model, inputTokens, outputTokens, rateOverride),
      timestamp: new Date().toISOString(),
    };
    this.entries.push(entry);
    return entry;
  }

  getEntries(): readonly SpendEntry[] {
    return this.entries;
  }
}

export interface ExtractedObjection {
  category: string;
  paraphrase: string;
  severity: 'high' | 'medium' | 'low';
  evidence_needed: string;
  comment_id: string;
}

export interface ValidationResult {
  validJson: boolean;
  accepted: ExtractedObjection[];
  droppedInvalidCitation: number;
  droppedMalformed: number;
  parseError?: string;
}

/**
 * Enforces P1 ("No citation, no warning"):
 * Parses model JSON output and strictly drops any item whose comment_id does not
 * exist in the set of input comment IDs.
 */
export function parseAndVerifyObjections(
  rawText: string,
  allowedCommentIds: Set<string>
): ValidationResult {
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
      validJson: false,
      accepted: [],
      droppedInvalidCitation: 0,
      droppedMalformed: 0,
      parseError: err instanceof Error ? err.message : String(err),
    };
  }

  const list = Array.isArray(parsed)
    ? parsed
    : typeof parsed === 'object' && parsed !== null && Array.isArray((parsed as { objections?: unknown }).objections)
      ? (parsed as { objections: unknown[] }).objections
      : null;

  if (!list) {
    return {
      validJson: false,
      accepted: [],
      droppedInvalidCitation: 0,
      droppedMalformed: 0,
      parseError: 'Expected JSON array or { objections: [...] }',
    };
  }

  const accepted: ExtractedObjection[] = [];
  let droppedInvalidCitation = 0;
  let droppedMalformed = 0;

  for (const item of list) {
    if (typeof item !== 'object' || item === null) {
      droppedMalformed++;
      continue;
    }
    const obj = item as Record<string, unknown>;
    const commentId = typeof obj.comment_id === 'string' ? obj.comment_id.trim() : '';
    const category = typeof obj.category === 'string' ? obj.category.trim() : '';
    const paraphrase = typeof obj.paraphrase === 'string' ? obj.paraphrase.trim() : '';
    const evidenceNeeded = typeof obj.evidence_needed === 'string' ? obj.evidence_needed.trim() : '';
    const severity = obj.severity === 'high' || obj.severity === 'medium' || obj.severity === 'low'
      ? obj.severity
      : 'medium';

    if (!category || !paraphrase || !evidenceNeeded) {
      droppedMalformed++;
      continue;
    }

    if (!commentId || !allowedCommentIds.has(commentId)) {
      droppedInvalidCitation++;
      continue;
    }

    accepted.push({
      category,
      paraphrase,
      severity,
      evidence_needed: evidenceNeeded,
      comment_id: commentId,
    });
  }

  return {
    validJson: true,
    accepted,
    droppedInvalidCitation,
    droppedMalformed,
  };
}
