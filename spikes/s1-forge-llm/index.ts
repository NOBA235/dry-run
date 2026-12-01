/**
 * S1 — Forge LLMs benchmark handler.
 * Calls Atlassian-hosted Claude models via @forge/llm on 20 realistic review comments,
 * comparing Haiku vs Sonnet on valid-JSON rate, P1 citation accuracy, latency, and cost.
 */

import Resolver from '@forge/resolver';
import { chat, list, type ChatResponse } from '@forge/llm';
import { TWENTY_REVIEW_COMMENTS } from './comments-20.ts';
import {
  SpikeSpendMeter,
  parseAndVerifyObjections,
  type ExtractedObjection,
} from './spend-meter.ts';

const resolver = new Resolver();

function extractText(response: ChatResponse): string {
  const choice = response.choices?.[0];
  if (!choice?.message?.content) return '';
  const content = choice.message.content;
  if (typeof content === 'string') return content;
  return content
    .map((part) => (typeof part === 'object' && part !== null && 'text' in part ? String(part.text) : ''))
    .join('');
}

interface ModelBenchmarkSummary {
  model: string;
  validJson: boolean;
  parseError?: string;
  acceptedCount: number;
  droppedInvalidCitation: number;
  droppedMalformed: number;
  expectedObjectionComments: number;
  citationAccuracyPct: number;
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number;
  latencyMs: number;
  sampleAccepted: ExtractedObjection[];
}

async function evaluateModel(model: string, meter: SpikeSpendMeter): Promise<ModelBenchmarkSummary> {
  const gate = meter.canSpend(0.05);
  if (!gate.allowed) {
    throw new Error(gate.reason ?? 'Budget cap blocked S1 benchmark');
  }

  const allowedIds = new Set(TWENTY_REVIEW_COMMENTS.map((c) => c.commentId));
  const expectedCount = TWENTY_REVIEW_COMMENTS.filter((c) => c.hasObjection).length;

  const userPayload = TWENTY_REVIEW_COMMENTS.map((c) => ({
    issue_key: c.issueKey,
    comment_id: c.commentId,
    body: c.body,
  }));

  const start = Date.now();
  const response = await chat({
    model,
    temperature: 0,
    max_completion_tokens: 2048,
    messages: [
      {
        role: 'system',
        content: [
          'You extract review objections from historical Jira review comments.',
          'Return ONLY valid JSON: { "objections": [ { "category": string, "paraphrase": string, "severity": "high"|"medium"|"low", "evidence_needed": string, "comment_id": string } ] }.',
          'Rules:',
          '1. Every objection MUST cite the exact comment_id from the input.',
          '2. Skip non-objection comments (status updates, acknowledgements, approvals).',
          '3. Never include people names or personal data. Keep paraphrases concise.',
        ].join('\n'),
      },
      {
        role: 'user',
        content: `Extract objections from these ${userPayload.length} review comments:\n${JSON.stringify(userPayload)}`,
      },
    ],
  });
  const latencyMs = Date.now() - start;

  const rawText = extractText(response);
  const validation = parseAndVerifyObjections(rawText, allowedIds);

  // Verified against @forge/llm@1.1.0 Usage interface (input_tokens / output_tokens)
  const inputTokens = response.usage?.input_tokens ?? 0;
  const outputTokens = response.usage?.output_tokens ?? 0;
  const spend = meter.record(model, inputTokens, outputTokens);

  const totalReturned = validation.accepted.length + validation.droppedInvalidCitation;
  const citationAccuracyPct =
    totalReturned > 0 ? Number(((validation.accepted.length / totalReturned) * 100).toFixed(1)) : 0;

  return {
    model,
    validJson: validation.validJson,
    parseError: validation.parseError,
    acceptedCount: validation.accepted.length,
    droppedInvalidCitation: validation.droppedInvalidCitation,
    droppedMalformed: validation.droppedMalformed,
    expectedObjectionComments: expectedCount,
    citationAccuracyPct,
    inputTokens,
    outputTokens,
    estimatedUsd: spend.estimatedUsd,
    latencyMs,
    sampleAccepted: validation.accepted.slice(0, 3),
  };
}

resolver.define('listModels', async () => {
  return await list();
});

resolver.define('runBenchmark', async () => {
  const meter = new SpikeSpendMeter(1.0); // Hard $1 cap for throwaway S1 spike
  const modelsToCompare = ['claude-haiku-5-5', 'claude-sonnet-4-6'];
  const results: ModelBenchmarkSummary[] = [];

  for (const model of modelsToCompare) {
    try {
      results.push(await evaluateModel(model, meter));
    } catch (err) {
      results.push({
        model,
        validJson: false,
        parseError: err instanceof Error ? err.message : String(err),
        acceptedCount: 0,
        droppedInvalidCitation: 0,
        droppedMalformed: 0,
        expectedObjectionComments: TWENTY_REVIEW_COMMENTS.filter((c) => c.hasObjection).length,
        citationAccuracyPct: 0,
        inputTokens: 0,
        outputTokens: 0,
        estimatedUsd: 0,
        latencyMs: 0,
        sampleAccepted: [],
      });
    }
  }

  return {
    totalEstimatedUsd: meter.getTotalUsd(),
    results,
  };
});

export const runBenchmark = resolver.getDefinitions();
