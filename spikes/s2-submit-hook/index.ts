/**
 * S2 — Submit-time hook comparison spike.
 *
 * Tests all three candidate integration surfaces:
 *   (a) jira:workflowValidator — synchronous transition gate (company-managed only, plain text errorMessage)
 *   (b) jira:issuePanel        — PRIMARY: interactive UI Kit panel with rich cited cards
 *   (c) avi:jira:updated:issue — FALLBACK: async trigger (up to 3 min delay) posting ADF summary comment
 */

import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';

const resolver = new Resolver();

/**
 * (a) Jira Workflow Validator handler.
 * Returns { result: boolean, errorMessage?: string }.
 * Limitation observed in docs: can only show a single plain-text string (no links, cards, or rich citations)
 * and is only available in company-managed workflows.
 */
export async function validatorHandler(event: {
  issue?: { key?: string; fields?: { summary?: string; description?: unknown } };
}) {
  const summary = event?.issue?.fields?.summary ?? '';
  const hasUnqualifiedSuperlative = /\b(fastest|#1|100%|zero-risk|guaranteed)\b/i.test(summary);

  if (hasUnqualifiedSuperlative) {
    return {
      result: false,
      errorMessage:
        'Dry Run (S2 Spike): Likely Legal objection — comparative claim without substantiation (see Dry Run panel for citations).',
    };
  }
  return { result: true };
}

/**
 * (b) Jira Issue Panel resolver (PRIMARY).
 * Runs asUser() (P2) and returns structured cited objections for rich UI Kit rendering.
 */
resolver.define('rehearseIssue', async ({ context }) => {
  const issueKey = (context.extension as { issue?: { key?: string } })?.issue?.key;
  if (!issueKey) {
    return { status: 'error', message: 'No Jira issue key in panel context.' };
  }

  const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,description,status`);
  if (!res.ok) {
    return { status: 'error', message: `Jira API error ${res.status}` };
  }
  const issue = (await res.json()) as { key: string; fields: { summary: string; status: { name: string } } };

  return {
    status: 'ok',
    issueKey: issue.key,
    issueStatus: issue.fields.status.name,
    mode: 's2-spike-deterministic',
    likelyObjections: [
      {
        category: 'Missing comparative claim substantiation',
        countText: 'Returned in 8 of 18 similar requests (Sample data)',
        fixHint: 'Attach dated source data or replace superlatives with qualified wording.',
        citations: [
          { issueKey: 'MKT-101', commentId: 'c-1-2' },
          { issueKey: 'MKT-105', commentId: 'c-5-2' },
        ],
      },
    ],
  };
});

export const panelResolver = resolver.getDefinitions();

/**
 * (c) Transition event trigger handler (OPTIONAL FALLBACK).
 * Fires asynchronously (up to 3 min delay) when status enters "In Legal Review",
 * filtered in manifest.yml to avoid unnecessary invocations.
 */
export async function transitionTriggerHandler(event: { issue?: { key?: string } }) {
  const issueKey = event?.issue?.key;
  if (!issueKey) return;

  const adfComment = {
    body: {
      type: 'doc',
      version: 1,
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Dry Run (S2 Spike): Rehearsal note posted asynchronously after transition. Open the Dry Run issue panel for interactive objection checks and citations.',
            },
          ],
        },
      ],
    },
  };

  await api.asApp().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(adfComment),
  });
}
