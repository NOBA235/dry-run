/**
 * Teamwork Graph Playbook Publisher (graph:connector, Principle P6 Graceful Degradation).
 *
 * Publishes each scope's aggregate playbook categories as `atlassian:document` objects
 * into Atlassian's Teamwork Graph so Rovo Search & Rovo Chat can discover them natively.
 *
 * Privacy & Policy invariants:
 *  - Aggregate playbook entries ONLY (zero emails, zero PII, zero raw comment text — P4).
 *  - Only publishes categories with >= 1 verified citation (P1).
 *  - Respects source visibility metadata (`permissions` scoping).
 *  - P6: If Teamwork Graph preview connector is unavailable or fails, catches cleanly and
 *    returns { available: false, status: 'not_available', ... } without breaking core flows.
 */

import type { Repositories } from '../db/repositories';
import { createLogger } from './logger';
import { getPlaybookForScope } from './playbook';

export interface GraphDocumentPayload {
  schemaVersion: '2.0';
  id: string;
  updateSequenceNumber: number;
  displayName: string;
  description: string;
  url: string;
  createdAt: string;
  lastUpdatedAt: string;
  permissions: {
    accessControls: Array<{
      principals: Array<{ type: 'EVERYONE' | 'PROJECT_USERS'; projectKey?: string }>;
    }>;
  };
  'atlassian:document': {
    type: { category: 'document'; iconUrl: string };
    content: {
      mimeType: 'text/plain';
      text: string;
    };
  };
}

export interface GraphSdkAdapter {
  setObjects(request: { connectionId: string; objects: GraphDocumentPayload[] }): Promise<unknown>;
}

const defaultGraphSdkAdapter: GraphSdkAdapter = {
  async setObjects(request) {
    const mod = await import('@forge/teamwork-graph');
    const fn = (mod.graph as unknown as { setObjects: (req: unknown) => Promise<unknown> }).setObjects;
    return fn(request);
  },
};

export interface GraphPublishResult {
  available: boolean;
  status: 'published' | 'empty' | 'not_available';
  publishedCount: number;
  documentIds: string[];
  reason?: string;
}

export async function buildPlaybookGraphDocuments(
  repos: Repositories,
  options: { siteBaseUrl?: string; projectKeyFilter?: string } = {}
): Promise<GraphDocumentPayload[]> {
  const scopes = await repos.scopes.list();
  const baseUrl = (options.siteBaseUrl ?? 'https://atlassian.net').replace(/\/$/, '');
  const nowIso = new Date().toISOString();
  const seq = Date.now();
  const docs: GraphDocumentPayload[] = [];

  for (const scope of scopes) {
    if (
      options.projectKeyFilter &&
      scope.projectKey.toUpperCase() !== options.projectKeyFilter.trim().toUpperCase()
    ) {
      continue;
    }

    const playbook = await getPlaybookForScope(repos, scope.id);
    if (!playbook || playbook.isEmpty) continue;

    for (const cat of playbook.categories) {
      if (cat.exampleCitations.length === 0) continue; // P1: no citation, no published entry
      const sampleTag = playbook.isSampleData ? ' (Sample data)' : '';
      const citationList = cat.exampleCitations
        .map((c) => `${c.issueKey}#${c.commentId}`)
        .join(', ');

      docs.push({
        schemaVersion: '2.0',
        id: `dry-run-playbook-${scope.id}-${cat.slug}`.slice(0, 120),
        updateSequenceNumber: seq,
        displayName: `[Dry Run Playbook · ${scope.projectKey}] ${cat.label}${sampleTag}`,
        description: `Returned in ${cat.returnedCycleCount} of ${playbook.totalReturnedCycles} similar requests for ${scope.reviewQueueName}. Fix: ${cat.fixHint}`,
        url: `${baseUrl}/jira/software/projects/${encodeURIComponent(scope.projectKey)}`,
        createdAt: cat.updatedAt || nowIso,
        lastUpdatedAt: cat.updatedAt || nowIso,
        permissions: {
          accessControls: [
            {
              principals: [{ type: 'PROJECT_USERS', projectKey: scope.projectKey }],
            },
          ],
        },
        'atlassian:document': {
          type: {
            category: 'document',
            iconUrl: 'https://developer.atlassian.com/platform/forge/images/icons/issue-panel-icon.svg',
          },
          content: {
            mimeType: 'text/plain',
            text: [
              `Dry Run Review Playbook${sampleTag}`,
              `Review Scope: ${scope.name} (${scope.projectKey})`,
              `Review Queue: ${scope.reviewQueueName}`,
              `Likely Objection: ${cat.label}`,
              `Severity: ${cat.severity}`,
              `Frequency: Returned in ${cat.returnedCycleCount} of ${playbook.totalReturnedCycles} returned cycles (${cat.returnRatePct}%)`,
              `Suggested Fix: ${cat.fixHint}`,
              `Example Citations: ${citationList}`,
            ].join('\n'),
          },
        },
      });
    }
  }

  return docs;
}

export async function publishPlaybooksToGraph(
  repos: Repositories,
  connectionId: string,
  options: {
    siteBaseUrl?: string;
    projectKeyFilter?: string;
    graphSdk?: GraphSdkAdapter;
  } = {}
): Promise<GraphPublishResult> {
  const logger = createLogger('graph-publisher');
  if (!connectionId || !connectionId.trim()) {
    return {
      available: false,
      status: 'not_available',
      publishedCount: 0,
      documentIds: [],
      reason: 'Teamwork Graph connector is not connected yet (Organization Admin setup required).',
    };
  }

  const docs = await buildPlaybookGraphDocuments(repos, {
    siteBaseUrl: options.siteBaseUrl,
    projectKeyFilter: options.projectKeyFilter,
  });

  if (docs.length === 0) {
    return {
      available: true,
      status: 'empty',
      publishedCount: 0,
      documentIds: [],
      reason: 'No cited playbook categories available to publish yet.',
    };
  }

  const sdk = options.graphSdk ?? defaultGraphSdkAdapter;
  try {
    await sdk.setObjects({ connectionId, objects: docs });
    logger.info('graph_playbooks_published', {
      publishedCount: docs.length,
    });
    return {
      available: true,
      status: 'published',
      publishedCount: docs.length,
      documentIds: docs.map((d) => d.id),
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    logger.warn('graph_publish_not_available', { error: reason });
    // P6: Graceful degradation — never crash core workflows
    return {
      available: false,
      status: 'not_available',
      publishedCount: 0,
      documentIds: [],
      reason: `Teamwork Graph publishing is not available on this site: ${reason}`,
    };
  }
}

export function validateGraphConnectionConfig(formData?: { jiraProjectKey?: string }) {
  const key = formData?.jiraProjectKey?.trim() ?? '';
  if (key && !/^[A-Z][A-Z0-9_]{1,19}$/i.test(key)) {
    return {
      isValid: false,
      errorMessage: 'Jira Project Key filter must be 2-20 letters, digits, or underscores (or leave blank for all scopes).',
    };
  }
  return { isValid: true };
}

export interface PreviewFeatureStatus {
  rovoAgent: { status: 'ready'; agentName: string; actionsCount: number };
  rovoMcp: {
    status: 'preview_requires_admin_toggle' | 'not_available';
    endpointTemplate: string;
    setupNote: string;
  };
  teamworkGraphConnector: {
    status: 'preview_requires_org_admin' | 'not_available';
    publishableCategoriesCount: number;
    setupNote: string;
  };
}

export async function getPreviewFeatureStatus(
  repos: Repositories,
  opts?: { mcpAvailable?: boolean; graphAvailable?: boolean }
): Promise<PreviewFeatureStatus> {
  const docs = await buildPlaybookGraphDocuments(repos);
  const mcpAvailable = opts?.mcpAvailable ?? true;
  const graphAvailable = opts?.graphAvailable ?? true;

  return {
    rovoAgent: {
      status: 'ready',
      agentName: 'Dry Run Coach',
      actionsCount: 4,
    },
    rovoMcp: {
      status: mcpAvailable ? 'preview_requires_admin_toggle' : 'not_available',
      endpointTemplate: 'https://mcp.atlassian.com/forge/<appId>',
      setupNote: mcpAvailable
        ? 'Preview feature: disabled by default. Enable Dry Run tools in Atlassian Admin → Apps → Sites → Connected apps → Tools.'
        : 'rovo:mcp is not available on this site. Core Jira Issue Panel and Rovo Coach remain fully functional.',
    },
    teamworkGraphConnector: {
      status: graphAvailable ? 'preview_requires_org_admin' : 'not_available',
      publishableCategoriesCount: docs.length,
      setupNote: graphAvailable
        ? 'Requires Organization Admin installation. Publishes aggregate playbook categories into Rovo Search.'
        : 'Teamwork Graph connector is not available on this site. Core Dry Run playbooks and rehearsals remain unaffected.',
    },
  };
}
