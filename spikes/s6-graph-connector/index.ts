/**
 * S6 — graph:connector spike publishing one aggregate Dry Run playbook document
 * linked to a Jira project into Teamwork Graph using @forge/teamwork-graph.
 *
 * IMPORTANT ARCHITECTURAL FINDING (DEC-004):
 * Official Atlassian docs state graph:connector and Teamwork Graph API reads
 * (requestTeamworkGraph) are MUTUALLY EXCLUSIVE inside a single Forge app.
 * Note also: installing an app with graph:connector requires Organization Admin permissions.
 */

import { graph } from '@forge/teamwork-graph';

export async function validateConnection(event: {
  formData?: { jiraProjectKey?: string };
}) {
  const projectKey = event?.formData?.jiraProjectKey?.trim();
  if (!projectKey) {
    return {
      isValid: false,
      errorMessage: 'Please enter a valid Jira project key (e.g. MKT).',
    };
  }
  return { isValid: true };
}

export async function onConnectionChange(event: {
  eventType?: 'CREATED' | 'UPDATED' | 'DELETED';
  connectionId?: string;
}) {
  return {
    acknowledged: true,
    eventType: event?.eventType ?? 'UNKNOWN',
    connectionId: event?.connectionId ?? null,
  };
}

export async function taskRunner(event: {
  connectionId: string;
  taskId?: string;
  formData?: { jiraProjectKey?: string };
}) {
  const projectKey = event?.formData?.jiraProjectKey?.trim() || 'MKT';
  const nowIso = new Date().toISOString();

  const playbookDocument = {
    schemaVersion: '2.0',
    id: `dry-run-playbook-${projectKey.toLowerCase()}-claim-substantiation`,
    updateSequenceNumber: Date.now(),
    displayName: `[Dry Run Playbook - ${projectKey}] Missing comparative claim substantiation`,
    description:
      'Returned in 8 of 18 returned Legal review cycles (Sample data). Fix: attach dated benchmark or customer quote approval before submitting.',
    url: `https://example.atlassian.net/jira/software/projects/${projectKey}`,
    createdAt: nowIso,
    lastUpdatedAt: nowIso,
    'atlassian:document': {
      type: { category: 'document', iconUrl: 'https://developer.atlassian.com/platform/forge/images/icons/issue-panel-icon.svg' },
      content: {
        mimeType: 'text/plain',
        text: [
          `Dry Run Review Playbook Category for Jira Project ${projectKey}`,
          'Category: Missing comparative claim substantiation',
          'Frequency: Returned in 8 of 18 similar requests (Sample data)',
          'Fix hint: Attach dated source data or replace superlatives ("fastest", "#1", "guaranteed") with qualified wording.',
          'Example citations: MKT-101#c-1-2, MKT-104#c-4-2, MKT-105#c-5-2',
        ].join('\n'),
      },
    },
  };

  // Publish aggregate playbook entry using the @forge/teamwork-graph SDK
  const setObjectsFn = (graph as unknown as { setObjects: (args: unknown) => Promise<unknown> }).setObjects;
  const response = await setObjectsFn({
    connectionId: event.connectionId,
    objects: [playbookDocument],
  });

  return { published: true, projectKey, response };
}
