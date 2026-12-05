/**
 * Versioned prompts for Dry Run's two-pass extraction & canonicalization pipeline.
 *
 * Every stored objection records the exact promptVersion that produced it so
 * prompt upgrades remain auditable and reproducible.
 */

import type { Message } from '@forge/llm';
import type { EligibleCycleComment } from './cycles';

export const EXTRACTION_PROMPT_VERSION = 'extract-v1';
export const CANONICALIZATION_PROMPT_VERSION = 'canon-v1';
export const REHEARSAL_PROMPT_VERSION = 'rehearse-v1';

export function buildExtractionMessages(
  issueKey: string,
  reviewQueueName: string,
  comments: EligibleCycleComment[]
): Message[] {
  const inputPayload = comments.map((c) => ({
    issue_key: issueKey,
    comment_id: c.commentId,
    text: c.plainText,
  }));

  return [
    {
      role: 'system',
      content: [
        `You extract concrete review objections raised by "${reviewQueueName}" when work was returned.`,
        'Return ONLY valid JSON matching this exact schema (no markdown commentary):',
        '{ "objections": [ { "category": string, "paraphrase": string, "severity": "high" | "medium" | "low", "evidence_needed": string, "comment_id": string } ] }',
        'Strict rules:',
        '1. Every objection MUST cite the exact comment_id from the input. If unsure, omit it.',
        '2. Ignore non-objection comments (status updates, thanks, approvals, scheduling).',
        '3. Write a concise, anonymized paraphrase (<= 220 chars). Never copy full comments verbatim and never include people names or emails.',
        '4. Use a short, descriptive noun phrase for category (e.g. "Missing comparative claim substantiation").',
        '5. If no concrete objections appear, return { "objections": [] }.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: `Extract objections from these ${inputPayload.length} returned-cycle comments on ${issueKey}:\n${JSON.stringify(inputPayload)}`,
    },
  ];
}

export function buildExtractionRepairMessages(
  originalMessages: Message[],
  previousInvalidOutput: string,
  validationError: string
): Message[] {
  return [
    ...originalMessages,
    {
      role: 'assistant',
      content: previousInvalidOutput.slice(0, 1500),
    },
    {
      role: 'user',
      content: [
        `Your previous response failed validation: ${validationError}`,
        'Return ONLY valid JSON: { "objections": [ { "category": string, "paraphrase": string, "severity": "high" | "medium" | "low", "evidence_needed": string, "comment_id": string } ] }.',
        'Every comment_id MUST exactly match one of the input comment_id values.',
      ].join('\n'),
    },
  ];
}

export interface RawCategorySummary {
  rawCategory: string;
  count: number;
  sampleParaphrases: string[];
  sampleEvidenceNeeded: string[];
}

export function buildCanonicalizationMessages(
  reviewQueueName: string,
  rawCategories: RawCategorySummary[],
  maxCanonicalCategories = 12
): Message[] {
  return [
    {
      role: 'system',
      content: [
        `You consolidate free-text review objection categories for "${reviewQueueName}" into a small, clear playbook (at most ${maxCanonicalCategories} categories).`,
        'Return ONLY valid JSON matching this exact schema:',
        '{ "categories": [ { "slug": string, "label": string, "severity": "high" | "medium" | "low", "fix_hint": string, "raw_categories": string[] } ] }',
        'Strict rules:',
        '1. Merge semantically equivalent raw_categories into one canonical category (e.g. "Unsubstantiated claims" + "Missing benchmark citation" -> "Missing comparative claim substantiation").',
        '2. Do NOT invent categories that have no matching raw_categories from the input.',
        '3. Every input rawCategory string should appear in exactly one canonical category\'s raw_categories list.',
        '4. Keep labels concise (4-10 words), calm, and actionable. Write a one-line fix_hint telling a submitter how to satisfy the review before submitting.',
      ].join('\n'),
    },
    {
      role: 'user',
      content: `Consolidate these ${rawCategories.length} extracted raw categories:\n${JSON.stringify(rawCategories)}`,
    },
  ];
}

export interface RehearsalCategoryPromptItem {
  slug: string;
  label: string;
  fixHint: string;
  returnedCycleCount: number;
  totalReturnedCycles: number;
}

export function buildRehearsalMessages(
  reviewQueueName: string,
  submission: { issueKey: string; summary: string; description: string; linkedConfluenceText?: string | null },
  topCategories: RehearsalCategoryPromptItem[]
): Message[] {
  const submissionPayload = {
    issue_key: submission.issueKey,
    summary: submission.summary.slice(0, 400),
    description: submission.description.slice(0, 3500),
    ...(submission.linkedConfluenceText
      ? { linked_confluence_excerpt: submission.linkedConfluenceText.slice(0, 2500) }
      : {}),
  };

  return [
    {
      role: 'system',
      content: [
        `You rehearse a draft submission before it goes to "${reviewQueueName}".`,
        'Check the submission ONLY against the provided historical playbook categories.',
        'Return ONLY valid JSON matching this exact schema:',
        '{ "assessments": [ { "category_slug": string, "status": "present" | "missing" | "unclear", "quoted_snippet": string, "reason": string } ] }',
        'Strict rules:',
        '1. Evaluate every provided category_slug using ONLY the exact slug strings given.',
        '2. Mark "missing" ONLY when the submission triggers the category risk AND lacks the required evidence/disclosure.',
        '3. Mark "present" when the submission clearly satisfies the requirement OR when the category does not apply to this request.',
        '4. Mark "unclear" when there is not enough detail to be confident.',
        '5. Always include a short quoted_snippet from the submission (<= 160 chars) supporting your assessment, and calm, supportive wording (never "will be rejected").',
      ].join('\n'),
    },
    {
      role: 'user',
      content: [
        `Playbook categories (${topCategories.length}):`,
        JSON.stringify(topCategories),
        '',
        'Draft submission:',
        JSON.stringify(submissionPayload),
      ].join('\n'),
    },
  ];
}
