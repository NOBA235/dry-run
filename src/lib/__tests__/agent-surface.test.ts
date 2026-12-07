import { describe, expect, it, vi } from 'vitest';
import { createRepositories } from '../../db/repositories';
import { InMemorySqlExecutor } from '../../db/__tests__/in-memory-sql';
import {
  actionExplainObjection,
  actionGetPlaybook,
  actionListTopReturns,
  actionRehearseIssue,
} from '../agent-actions';
import {
  getPreviewFeatureStatus,
  publishPlaybooksToGraph,
  validateGraphConnectionConfig,
  type GraphDocumentPayload,
} from '../graph-publisher';
import { LlmGateway } from '../llm-gateway';
import { loadSampleData } from '../sample-loader';
import { DEMO_FIXED_DRAFT, DEMO_UNFIXED_DRAFT } from '../ui-state';

function createZeroCallGateway(repos: ReturnType<typeof createRepositories>) {
  return new LlmGateway(repos, {
    list: vi.fn(async () => ({ models: [] })),
    chat: vi.fn(async () => {
      throw new Error('Unexpected LLM call in zero-LLM test');
    }),
  });
}

describe('Dry Run Coach (rovo:agent) & rovo:mcp — 5 realistic conversations', () => {
  it('handles all 5 realistic conversations with citations and clean refusal when no playbook exists', async () => {
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);
    await loadSampleData(repos);
    const gateway = createZeroCallGateway(repos);
    const deps = { repos, gateway };

    // Conversation 1: "What does Legal usually send back?"
    const conv1 = await actionGetPlaybook(deps, { reviewQueue: 'Legal' });
    expect(conv1.found).toBe(true);
    expect(conv1.isSampleData).toBe(true);
    expect(conv1.label).toBe('Sample data');
    expect(conv1.categories).toHaveLength(5);
    expect(conv1.categories![0].citations.length).toBeGreaterThanOrEqual(2);
    expect(conv1.categories![0].citations[0].issueKey).toMatch(/^MKT-/);
    expect(conv1.categories![0].citations[0].commentId).toBeTruthy();

    // Conversation 2 (also mirrors external MCP client rehearse-issue call): unfixed -> fixed
    const conv2Flagged = await actionRehearseIssue(deps, {
      reviewQueue: 'Legal',
      issueKey: DEMO_UNFIXED_DRAFT.issueKey,
      draftSummary: DEMO_UNFIXED_DRAFT.summary,
      draftDescription: DEMO_UNFIXED_DRAFT.description,
    });
    expect(conv2Flagged.found).toBe(true);
    expect(conv2Flagged.result?.likelyObjections.length).toBeGreaterThanOrEqual(3);
    expect(conv2Flagged.result?.likelyObjections[0].citations.length).toBeGreaterThan(0);

    const conv2Fixed = await actionRehearseIssue(deps, {
      reviewQueue: 'Legal',
      issueKey: DEMO_FIXED_DRAFT.issueKey,
      draftSummary: DEMO_FIXED_DRAFT.summary,
      draftDescription: DEMO_FIXED_DRAFT.description,
    });
    expect(conv2Fixed.found).toBe(true);
    expect(conv2Fixed.result?.likelyObjections).toHaveLength(0);

    // Conversation 3: "Explain the missing comparative claim substantiation objection"
    const conv3 = await actionExplainObjection(deps, {
      categoryQuery: 'claim substantiation',
      reviewQueue: 'Legal',
    });
    expect(conv3.found).toBe(true);
    expect(conv3.objection?.slug).toBe('claim-substantiation');
    expect(conv3.objection?.countText).toContain('8 of 19');
    expect(conv3.objection?.fixHint.length).toBeGreaterThan(10);
    expect(conv3.objection?.citations.length).toBe(3);

    // Conversation 4: "What are the top 3 return reasons?"
    const conv4 = await actionListTopReturns(deps, { limit: 3 });
    expect(conv4.found).toBe(true);
    expect(conv4.items).toHaveLength(3);
    expect(conv4.items[0].returnedCycleCount).toBeGreaterThanOrEqual(
      conv4.items[1].returnedCycleCount
    );

    // Conversation 5: "What does Finance Procurement usually send back?" -> refuses cleanly, never guesses!
    const conv5 = await actionGetPlaybook(deps, { reviewQueue: 'Finance Procurement' });
    expect(conv5.found).toBe(false);
    expect(conv5.categories).toBeUndefined();
    expect(conv5.refusalMessage).toContain('No playbook exists');
  });

  it('enforces P2 display-time permission masking in agent actions on live scopes', async () => {
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);
    const scope = await repos.scopes.create({
      name: 'Security Architecture Review',
      projectKey: 'SEC',
      issueTypes: ['Task'],
      reviewQueueName: 'Security Review Queue',
      submittedStatus: 'In Security Review',
      returnedStatus: 'Changes Requested',
      approvedStatus: 'Approved',
      isSample: false,
    });

    await repos.categories.upsert({
      scopeId: scope.id,
      slug: 'missing-threat-model',
      label: 'Missing threat model document',
      severity: 'high',
      fixHint: 'Attach an updated threat model before requesting Security review.',
      returnedCycleCount: 5,
      totalReturnedCycles: 9,
      exampleCitations: [
        { issueKey: 'SEC-10', commentId: 'c-10', paraphrase: 'Restricted private security finding.' },
        { issueKey: 'SEC-11', commentId: 'c-11', paraphrase: 'Public architecture ticket missing threat model.' },
      ],
    });

    const gateway = createZeroCallGateway(repos);
    const res = await actionGetPlaybook(
      {
        repos,
        gateway,
        visibilityChecker: async (issueKey) => issueKey !== 'SEC-10',
      },
      { reviewQueue: 'Security' }
    );

    expect(res.found).toBe(true);
    expect(res.categories![0].restrictedSourceCount).toBe(1);
    expect(res.categories![0].citations[0]).toEqual({
      restricted: true,
      issueKey: null,
      commentId: null,
      paraphrase: null,
    });
    expect(res.categories![0].citations[1].issueKey).toBe('SEC-11');
  });
});

describe('Teamwork Graph connector (graph:connector) & P6 "not available" graceful degradation', () => {
  it('publishes aggregate playbook categories as atlassian:document objects with project permissions', async () => {
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);
    await loadSampleData(repos);

    const publishedBatches: GraphDocumentPayload[][] = [];
    const res = await publishPlaybooksToGraph(repos, 'conn-123', {
      siteBaseUrl: 'https://demo.atlassian.net',
      graphSdk: {
        async setObjects({ objects }) {
          publishedBatches.push(objects);
          return { accepted: objects.length };
        },
      },
    });

    expect(res.available).toBe(true);
    expect(res.status).toBe('published');
    expect(res.publishedCount).toBe(5);
    expect(publishedBatches).toHaveLength(1);
    expect(publishedBatches[0][0]['atlassian:document'].content.text).toContain('Example Citations:');
    expect(publishedBatches[0][0].permissions.accessControls[0].principals[0]).toEqual({
      type: 'PROJECT_USERS',
      projectKey: 'MKT',
    });
  });

  it('degrades gracefully with explicit "not_available" state when preview features are disabled or fail (P6)', async () => {
    const db = new InMemorySqlExecutor();
    const repos = createRepositories(db);
    await loadSampleData(repos);

    // Case A: Graph connector not connected
    const noConn = await publishPlaybooksToGraph(repos, '');
    expect(noConn.available).toBe(false);
    expect(noConn.status).toBe('not_available');
    expect(noConn.reason).toContain('not connected');

    // Case B: Teamwork Graph SDK throws (e.g. preview not enabled on site)
    const sdkErr = await publishPlaybooksToGraph(repos, 'conn-123', {
      graphSdk: {
        async setObjects() {
          throw new Error('Teamwork Graph API unavailable in this tenant');
        },
      },
    });
    expect(sdkErr.available).toBe(false);
    expect(sdkErr.status).toBe('not_available');
    expect(sdkErr.reason).toContain('not available');

    // Case C: Preview status report cleanly reflects "not_available" for both rovo:mcp and graph:connector
    const status = await getPreviewFeatureStatus(repos, {
      mcpAvailable: false,
      graphAvailable: false,
    });
    expect(status.rovoAgent.status).toBe('ready');
    expect(status.rovoMcp.status).toBe('not_available');
    expect(status.rovoMcp.setupNote).toContain('not available');
    expect(status.teamworkGraphConnector.status).toBe('not_available');
    expect(status.teamworkGraphConnector.setupNote).toContain('not available');

    // Validate connector form config helper
    expect(validateGraphConnectionConfig({ jiraProjectKey: '' }).isValid).toBe(true);
    expect(validateGraphConnectionConfig({ jiraProjectKey: 'MKT' }).isValid).toBe(true);
    expect(validateGraphConnectionConfig({ jiraProjectKey: '123-bad!' }).isValid).toBe(false);
  });
});
