/**
 * Single Cost-Guarded Forge LLM Gateway (Principle P5 & P7).
 *
 * This module is the ONLY place in Dry Run that calls @forge/llm.
 * Every call:
 *   1. Checks the admin kill switch and hard USD budget cap against spend_ledger.
 *   2. Refuses over-budget or killed calls and invokes the caller's deterministic fallback hook.
 *   3. Enforces a hard execution timeout so Forge functions never hang.
 *   4. Uses verified @forge/llm@1.1.0 Usage fields (input_tokens, output_tokens) and
 *      credit-to-USD rates ($0.10/input credit, $0.50/output credit), refreshed via list().
 *   5. Logs tokens, model, and estimated USD to spend_ledger — NEVER prompts or comment text.
 */

import type { ChatResponse, Message, ModelDetails, Prompt } from '@forge/llm';
import type { Repositories } from '../db/repositories';
import { createLogger } from './logger';
import type { SpendPurpose } from './types';

export const CREDIT_PRICE_USD = {
  input: 0.1,
  output: 0.5,
} as const;

export interface CreditRate {
  inputCreditsPer1M: number;
  outputCreditsPer1M: number;
}

/**
 * Verified Forge LLM credit conversion rates (developer.atlassian.com, Dec 2026).
 * Overridden dynamically at runtime when @forge/llm list() returns active pricing.
 */
export const FALLBACK_MODEL_RATES: Record<string, CreditRate> = {
  'claude-haiku-5-5': { inputCreditsPer1M: 5, outputCreditsPer1M: 5 },
  'claude-haiku-4-5-20251001': { inputCreditsPer1M: 10, outputCreditsPer1M: 10 },
  'claude-sonnet-4-6': { inputCreditsPer1M: 30, outputCreditsPer1M: 30 },
  'claude-sonnet-5': { inputCreditsPer1M: 30, outputCreditsPer1M: 30 },
  'claude-sonnet-5-5': { inputCreditsPer1M: 30, outputCreditsPer1M: 30 },
};

const CONSERVATIVE_DEFAULT_RATE: CreditRate = {
  inputCreditsPer1M: 30,
  outputCreditsPer1M: 30,
};

export function calculateCostUsd(
  inputTokens: number,
  outputTokens: number,
  rate: CreditRate
): number {
  const safeIn = Math.max(0, inputTokens);
  const safeOut = Math.max(0, outputTokens);
  const inputCredits = (safeIn / 1_000_000) * rate.inputCreditsPer1M;
  const outputCredits = (safeOut / 1_000_000) * rate.outputCreditsPer1M;
  return Number((inputCredits * CREDIT_PRICE_USD.input + outputCredits * CREDIT_PRICE_USD.output).toFixed(6));
}

export function estimateTokensFromMessages(messages: Message[]): number {
  let chars = 0;
  for (const m of messages) {
    if (typeof m.content === 'string') {
      chars += m.content.length;
    } else if (Array.isArray(m.content)) {
      for (const part of m.content) {
        chars += part.text?.length ?? 0;
      }
    }
  }
  return Math.max(1, Math.ceil(chars / 4));
}

export function extractTextFromChatResponse(response: ChatResponse): string {
  const content = response.choices?.[0]?.message?.content;
  if (!content) return '';
  if (typeof content === 'string') return content;
  return content.map((part) => part.text ?? '').join('');
}

export interface LlmProviderAdapter {
  chat: (prompt: Prompt) => Promise<ChatResponse>;
  list: () => Promise<{ models: ModelDetails[] }>;
}

// Lazily loads @forge/llm inside Forge runtime so pure unit tests can inject a mock provider
// without triggering @forge/api's top-level runtime check.
const defaultProvider: LlmProviderAdapter = {
  async chat(prompt) {
    const mod = await import('@forge/llm');
    return mod.chat(prompt);
  },
  async list() {
    const mod = await import('@forge/llm');
    return mod.list();
  },
};

export interface GatewayCallRequest<TFallback = unknown> {
  purpose: SpendPurpose;
  scopeId?: string | null;
  model?: string;
  messages: Message[];
  temperature?: number;
  maxCompletionTokens?: number;
  timeoutMs?: number;
  /** Deterministic fallback executed automatically when capped, killed, or errored (P5). */
  fallback?: () => Promise<TFallback> | TFallback;
}

export type GatewayCallResponse<TFallback = unknown> =
  | {
      ok: true;
      blocked: false;
      text: string;
      model: string;
      inputTokens: number;
      outputTokens: number;
      estimatedUsd: number;
      remainingBudgetUsd: number;
    }
  | {
      ok: false;
      blocked: true;
      blockReason: 'kill_switch' | 'budget_cap';
      message: string;
      fallbackResult?: TFallback;
    }
  | {
      ok: false;
      blocked: false;
      error: string;
      fallbackResult?: TFallback;
    };

export class LlmGateway {
  private readonly logger = createLogger('llm-gateway');
  private cachedModels: ModelDetails[] | null = null;

  constructor(
    private readonly repos: Repositories,
    private readonly provider: LlmProviderAdapter = defaultProvider
  ) {}

  async listModels(): Promise<ModelDetails[]> {
    if (this.cachedModels) return this.cachedModels;
    try {
      const res = await this.provider.list();
      this.cachedModels = res.models ?? [];
      return this.cachedModels;
    } catch (err) {
      this.logger.warn('llm_list_models_failed', { error: err });
      return [];
    }
  }

  async resolveRate(model: string): Promise<CreditRate> {
    const liveModels = await this.listModels();
    const matched = liveModels.find((m) => m.model === model);
    if (matched?.pricing) {
      return {
        inputCreditsPer1M: matched.pricing.inputCreditsPerMillionTokens,
        outputCreditsPer1M: matched.pricing.outputCreditsPerMillionTokens,
      };
    }
    return FALLBACK_MODEL_RATES[model] ?? CONSERVATIVE_DEFAULT_RATE;
  }

  async call<TFallback = unknown>(
    req: GatewayCallRequest<TFallback>
  ): Promise<GatewayCallResponse<TFallback>> {
    const settings = await this.repos.settings.getOrCreateDefault();
    const model = req.model ?? settings.defaultModel;
    const maxCompletionTokens = req.maxCompletionTokens ?? 1024;
    const timeoutMs = req.timeoutMs ?? 25_000;
    const rate = await this.resolveRate(model);

    // 1. Kill switch check (P5)
    if (settings.killSwitch) {
      await this.repos.spendLedger.record({
        purpose: req.purpose,
        scopeId: req.scopeId ?? null,
        model,
        inputTokens: 0,
        outputTokens: 0,
        inputCreditsPer1M: rate.inputCreditsPer1M,
        outputCreditsPer1M: rate.outputCreditsPer1M,
        estimatedUsd: 0,
        status: 'blocked_kill_switch',
      });
      this.logger.warn('llm_call_blocked_kill_switch', { purpose: req.purpose, model });
      const fallbackResult = req.fallback ? await req.fallback() : undefined;
      return {
        ok: false,
        blocked: true,
        blockReason: 'kill_switch',
        message: 'LLM calls are paused by the admin kill switch. Using deterministic fallback.',
        fallbackResult,
      };
    }

    // 2. Budget cap check (P5)
    const spentSoFar = await this.repos.spendLedger.getTotalSpendUsd();
    const estInputTokens = estimateTokensFromMessages(req.messages);
    const worstCaseCallUsd = calculateCostUsd(estInputTokens, maxCompletionTokens, rate);

    if (spentSoFar >= settings.budgetCapUsd || spentSoFar + worstCaseCallUsd > settings.budgetCapUsd) {
      await this.repos.spendLedger.record({
        purpose: req.purpose,
        scopeId: req.scopeId ?? null,
        model,
        inputTokens: 0,
        outputTokens: 0,
        inputCreditsPer1M: rate.inputCreditsPer1M,
        outputCreditsPer1M: rate.outputCreditsPer1M,
        estimatedUsd: 0,
        status: 'blocked_cap',
      });
      this.logger.warn('llm_call_blocked_budget_cap', {
        purpose: req.purpose,
        model,
        spentSoFar,
        worstCaseCallUsd,
        budgetCapUsd: settings.budgetCapUsd,
      });
      const fallbackResult = req.fallback ? await req.fallback() : undefined;
      return {
        ok: false,
        blocked: true,
        blockReason: 'budget_cap',
        message: `Budget cap reached ($${spentSoFar.toFixed(4)} / $${settings.budgetCapUsd.toFixed(2)}). Using deterministic fallback.`,
        fallbackResult,
      };
    }

    // 3. Execute Forge LLM chat() with hard timeout
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    try {
      const chatPromise = this.provider.chat({
        model,
        messages: req.messages,
        temperature: req.temperature ?? 0,
        max_completion_tokens: maxCompletionTokens,
      });
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(() => {
          reject(new Error(`Forge LLM request timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      });

      const response = await Promise.race([chatPromise, timeoutPromise]);
      const text = extractTextFromChatResponse(response);
      const inputTokens = response.usage?.input_tokens ?? estInputTokens;
      const outputTokens = response.usage?.output_tokens ?? Math.ceil(text.length / 4);
      const estimatedUsd = calculateCostUsd(inputTokens, outputTokens, rate);

      await this.repos.spendLedger.record({
        purpose: req.purpose,
        scopeId: req.scopeId ?? null,
        model,
        inputTokens,
        outputTokens,
        inputCreditsPer1M: rate.inputCreditsPer1M,
        outputCreditsPer1M: rate.outputCreditsPer1M,
        estimatedUsd,
        status: 'completed',
      });

      this.logger.info('llm_call_completed', {
        purpose: req.purpose,
        model,
        inputTokens,
        outputTokens,
        estimatedUsd,
      });

      return {
        ok: true,
        blocked: false,
        text,
        model,
        inputTokens,
        outputTokens,
        estimatedUsd,
        remainingBudgetUsd: Number(Math.max(0, settings.budgetCapUsd - (spentSoFar + estimatedUsd)).toFixed(6)),
      };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      await this.repos.spendLedger.record({
        purpose: req.purpose,
        scopeId: req.scopeId ?? null,
        model,
        inputTokens: 0,
        outputTokens: 0,
        inputCreditsPer1M: rate.inputCreditsPer1M,
        outputCreditsPer1M: rate.outputCreditsPer1M,
        estimatedUsd: 0,
        status: 'error',
      });
      this.logger.error('llm_call_failed', { purpose: req.purpose, model, error: errMsg });
      const fallbackResult = req.fallback ? await req.fallback() : undefined;
      return {
        ok: false,
        blocked: false,
        error: errMsg,
        fallbackResult,
      };
    } finally {
      if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);
    }
  }
}
