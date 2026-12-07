/**
 * Forge function entrypoints for Dry Run.
 * Handlers stay thin: validate input -> delegate to repositories / src/lib -> return structured responses.
 */

import Resolver from '@forge/resolver';
import { ensureMigrationsRun, runMigrations } from './db/migrations';
import { createRepositories } from './db/repositories';
import { forgeSqlExecutor } from './db/sql-client';
import {
  actionExplainObjection,
  actionGetPlaybook,
  actionListTopReturns,
  actionRehearseIssue,
  type ExplainObjectionInput,
  type GetPlaybookInput,
  type ListTopReturnsInput,
  type RehearseIssueActionInput,
} from './lib/agent-actions';
import {
  forgeBackfillQueue,
  processBackfillBatch,
  resumeBackfill,
  startBackfill,
  type BackfillQueuePayload,
} from './lib/backfill';
import {
  getPreviewFeatureStatus,
  publishPlaybooksToGraph,
  validateGraphConnectionConfig,
} from './lib/graph-publisher';
import { syncIssueIncrementally, type JiraTriggerEvent } from './lib/incremental-sync';
import { forgeJiraClient } from './lib/jira-client';
import { loadIssueContextAsUser } from './lib/jira-context';
import { FALLBACK_MODEL_RATES, LlmGateway } from './lib/llm-gateway';
import { createLogger } from './lib/logger';
import { getPlaybookForScope } from './lib/playbook';
import { rehearseSubmission, type CitationVisibilityChecker } from './lib/rehearsal';
import { loadSampleData } from './lib/sample-loader';
import type { BackfillJob, CreateScopeInput, SubmissionInput, UpdateSettingsInput } from './lib/types';
import { validateCreateScopeInput, validateUpdateSettingsInput } from './lib/validation';

const logger = createLogger('handlers');
const repos = createRepositories(forgeSqlExecutor);
const llmGateway = new LlmGateway(repos);
const adminResolver = new Resolver();
const panelResolver = new Resolver();
const workspaceResolver = new Resolver();

/**
 * Display-time Jira permission check (Principle P2).
 * Reads asUser() so citations pointing to restricted issues never leak text.
 */
const asUserCitationVisibility: CitationVisibilityChecker = async (issueKey: string) => {
  const forgeApi = await import('@forge/api');
  const api = forgeApi.default;
  const { assumeTrustedRoute } = forgeApi;
  const res = await api
    .asUser()
    .requestJira(assumeTrustedRoute(`/rest/api/3/issue/${encodeURIComponent(issueKey)}?fields=summary`), {
      headers: { Accept: 'application/json' },
    });
  return res.ok;
};

/**
 * Lifecycle trigger (avi:forge:installed:app / avi:forge:upgraded:app).
 * Applies idempotent Forge SQL schema migrations and initializes default settings.
 */
export async function lifecycleHandler(event: { eventType?: string }) {
  try {
    const applied = await runMigrations();
    await repos.settings.getOrCreateDefault();
    logger.info('lifecycle_migrations_completed', {
      eventType: event?.eventType ?? 'unknown',
      appliedCount: applied.length,
    });
    return { ok: true, applied };
  } catch (err) {
    logger.error('lifecycle_migrations_failed', { error: err });
    throw err;
  }
}

/**
 * Forge Queue consumer (backfill-queue, timeoutSeconds: 900).
 * Processes one resumable, idempotent batch of Jira issues and re-enqueues next page if needed.
 */
export async function backfillConsumerHandler(event: { body: BackfillQueuePayload }) {
  await ensureMigrationsRun();
  return processBackfillBatch(repos, forgeJiraClient, forgeBackfillQueue, event.body);
}

/**
 * Incremental Jira sync trigger (avi:jira:updated:issue, avi:jira:commented:issue).
 */
export async function incrementalSyncHandler(event: JiraTriggerEvent) {
  try {
    await ensureMigrationsRun();
    return await syncIssueIncrementally(repos, forgeJiraClient, event);
  } catch (err) {
    logger.error('incremental_sync_failed', { error: err });
    throw err;
  }
}

async function buildScopeTelemetry(scopeIds: string[]) {
  const backfillJobsByScope: Record<string, BackfillJob | null> = {};
  const cycleCountsByScope: Record<string, number> = {};

  for (const id of scopeIds) {
    backfillJobsByScope[id] = await repos.backfillJobs.getLatestByScope(id);
    const cycles = await repos.cycles.listByScope(id);
    cycleCountsByScope[id] = cycles.length;
  }

  return { backfillJobsByScope, cycleCountsByScope };
}

adminResolver.define('getAdminDashboard', async () => {
  try {
    await ensureMigrationsRun();
    const settings = await repos.settings.getOrCreateDefault();
    const scopes = await repos.scopes.list();
    const spendSummary = await repos.spendLedger.getSummary(settings, 15);
    const { backfillJobsByScope, cycleCountsByScope } = await buildScopeTelemetry(
      scopes.map((s) => s.id)
    );
    const previewStatus = await getPreviewFeatureStatus(repos);

    return {
      ok: true,
      settings,
      scopes,
      spendSummary,
      backfillJobsByScope,
      cycleCountsByScope,
      previewStatus,
      supportedModels: Object.keys(FALLBACK_MODEL_RATES),
    };
  } catch (err) {
    logger.error('admin_dashboard_load_failed', { error: err });
    return {
      ok: false,
      error: 'Could not load Dry Run administration data. Please refresh or retry.',
    };
  }
});

adminResolver.define('updateSettings', async ({ payload }) => {
  try {
    await ensureMigrationsRun();
    const validation = validateUpdateSettingsInput((payload ?? {}) as Partial<UpdateSettingsInput>);
    if (!validation.ok || !validation.value) {
      return { ok: false, errors: validation.errors };
    }
    const settings = await repos.settings.update(validation.value);
    const spendSummary = await repos.spendLedger.getSummary(settings, 15);
    logger.info('admin_settings_updated', {
      budgetCapUsd: settings.budgetCapUsd,
      killSwitch: settings.killSwitch,
      defaultModel: settings.defaultModel,
    });
    return { ok: true, settings, spendSummary };
  } catch (err) {
    logger.error('admin_settings_update_failed', { error: err });
    return { ok: false, errors: ['Failed to save settings. Please try again.'] };
  }
});

adminResolver.define('createScope', async ({ payload }) => {
  try {
    await ensureMigrationsRun();
    const validation = validateCreateScopeInput((payload ?? {}) as Partial<CreateScopeInput>);
    if (!validation.ok || !validation.value) {
      return { ok: false, errors: validation.errors };
    }
    const scope = await repos.scopes.create(validation.value);
    const scopes = await repos.scopes.list();
    const telemetry = await buildScopeTelemetry(scopes.map((s) => s.id));
    logger.info('admin_scope_created', { scopeId: scope.id, projectKey: scope.projectKey });
    return { ok: true, scope, scopes, ...telemetry };
  } catch (err) {
    logger.error('admin_scope_create_failed', { error: err });
    return { ok: false, errors: ['Failed to create review scope. Please try again.'] };
  }
});

adminResolver.define('updateScope', async ({ payload }) => {
  try {
    await ensureMigrationsRun();
    const { id, ...rest } = (payload ?? {}) as { id?: string } & Partial<CreateScopeInput>;
    if (!id) {
      return { ok: false, errors: ['Scope ID is required.'] };
    }
    const validation = validateCreateScopeInput(rest);
    if (!validation.ok || !validation.value) {
      return { ok: false, errors: validation.errors };
    }
    const updated = await repos.scopes.update(id, validation.value);
    if (!updated) {
      return { ok: false, errors: ['Review scope not found.'] };
    }
    const scopes = await repos.scopes.list();
    const telemetry = await buildScopeTelemetry(scopes.map((s) => s.id));
    logger.info('admin_scope_updated', { scopeId: id, projectKey: updated.projectKey });
    return { ok: true, scope: updated, scopes, ...telemetry };
  } catch (err) {
    logger.error('admin_scope_update_failed', { error: err });
    return { ok: false, errors: ['Failed to update review scope. Please try again.'] };
  }
});

adminResolver.define('deleteScope', async ({ payload }) => {
  try {
    await ensureMigrationsRun();
    const id = (payload as { id?: string } | undefined)?.id;
    if (!id) {
      return { ok: false, error: 'Scope ID is required.' };
    }
    const deleted = await repos.scopes.delete(id);
    const scopes = await repos.scopes.list();
    const telemetry = await buildScopeTelemetry(scopes.map((s) => s.id));
    logger.info('admin_scope_deleted', { scopeId: id, deleted });
    return { ok: true, deleted, scopes, ...telemetry };
  } catch (err) {
    logger.error('admin_scope_delete_failed', { error: err });
    return { ok: false, error: 'Failed to delete review scope.' };
  }
});

adminResolver.define('startScopeBackfill', async ({ payload }) => {
  try {
    await ensureMigrationsRun();
    const scopeId = (payload as { scopeId?: string } | undefined)?.scopeId;
    if (!scopeId) {
      return { ok: false, error: 'Scope ID is required.' };
    }
    const job = await startBackfill(repos, forgeBackfillQueue, scopeId);
    logger.info('admin_backfill_started', { jobId: job.id, scopeId });
    return { ok: true, job };
  } catch (err) {
    logger.error('admin_backfill_start_failed', { error: err });
    return { ok: false, error: 'Could not start backfill job.' };
  }
});

adminResolver.define('resumeScopeBackfill', async ({ payload }) => {
  try {
    await ensureMigrationsRun();
    const jobId = (payload as { jobId?: string } | undefined)?.jobId;
    if (!jobId) {
      return { ok: false, error: 'Job ID is required.' };
    }
    const job = await resumeBackfill(repos, forgeBackfillQueue, jobId);
    logger.info('admin_backfill_resumed', { jobId: job.id, scopeId: job.scopeId });
    return { ok: true, job };
  } catch (err) {
    logger.error('admin_backfill_resume_failed', { error: err });
    return { ok: false, error: 'Could not resume backfill job.' };
  }
});

adminResolver.define('loadSampleData', async () => {
  try {
    await ensureMigrationsRun();
    const summary = await loadSampleData(repos);
    const settings = await repos.settings.getOrCreateDefault();
    const scopes = await repos.scopes.list();
    const telemetry = await buildScopeTelemetry(scopes.map((s) => s.id));
    logger.info('admin_sample_data_loaded', {
      scopeId: summary.scopeId,
      cyclesUpserted: summary.cyclesUpserted,
      categoriesUpserted: summary.categoriesUpserted,
    });
    return { ok: true, summary, settings, scopes, ...telemetry };
  } catch (err) {
    logger.error('admin_sample_data_load_failed', { error: err });
    return { ok: false, error: 'Could not load sample data.' };
  }
});

adminResolver.define('getScopePlaybook', async ({ payload }) => {
  try {
    await ensureMigrationsRun();
    const scopeId = (payload as { scopeId?: string } | undefined)?.scopeId;
    if (!scopeId) {
      return { ok: false, error: 'Scope ID is required.' };
    }
    const playbook = await getPlaybookForScope(repos, scopeId);
    if (!playbook) {
      return { ok: false, error: 'Review scope not found.' };
    }
    return { ok: true, playbook };
  } catch (err) {
    logger.error('playbook_read_failed', { error: err });
    return { ok: false, error: 'Could not load playbook.' };
  }
});

adminResolver.define('rehearseIssue', async ({ payload }) => {
  try {
    await ensureMigrationsRun();
    const input = payload as Partial<SubmissionInput> | undefined;
    if (!input?.scopeId || !input?.issueKey || !input?.summary) {
      return { ok: false, error: 'scopeId, issueKey, and summary are required.' };
    }
    const scope = await repos.scopes.getById(input.scopeId);
    const result = await rehearseSubmission(
      repos,
      llmGateway,
      {
        scopeId: input.scopeId,
        issueKey: input.issueKey,
        summary: input.summary,
        description: input.description ?? '',
        linkedConfluenceText: input.linkedConfluenceText ?? null,
      },
      {
        // Sample scopes use synthetic MKT-1xx keys; live scopes verify citation visibility asUser (P2)
        visibilityChecker: scope?.isSample ? undefined : asUserCitationVisibility,
      }
    );
    return { ok: true, result };
  } catch (err) {
    logger.error('rehearsal_handler_failed', { error: err });
    return { ok: false, error: 'Could not complete rehearsal check.' };
  }
});

adminResolver.define('getScopeBacktest', async ({ payload }) => {
  try {
    await ensureMigrationsRun();
    const scopeId = (payload as { scopeId?: string } | undefined)?.scopeId;
    if (!scopeId) {
      return { ok: false, error: 'Scope ID is required.' };
    }
    const backtest = await repos.backtests.getLatestByScope(scopeId);
    return { ok: true, backtest };
  } catch (err) {
    logger.error('backtest_read_failed', { error: err });
    return { ok: false, error: 'Could not load backtest results.' };
  }
});

export const adminHandler = adminResolver.getDefinitions();

// --- Jira Issue Panel Resolvers ---

panelResolver.define('getIssuePanelBootstrap', async ({ context }) => {
  try {
    await ensureMigrationsRun();
    const issueKey = (context.extension as { issue?: { key?: string } })?.issue?.key ?? '';
    const projectKey = (context.extension as { project?: { key?: string } })?.project?.key ?? '';
    const settings = await repos.settings.getOrCreateDefault();
    const scopes = await repos.scopes.list();
    const spendSummary = await repos.spendLedger.getSummary(settings, 1);

    const matchingProjectScope = projectKey
      ? scopes.find((s) => s.projectKey.toUpperCase() === projectKey.toUpperCase())
      : undefined;
    const defaultScopeId = matchingProjectScope?.id ?? scopes[0]?.id ?? null;

    return {
      ok: true,
      issueKey,
      scopes,
      defaultScopeId,
      isCapped: spendSummary.isCapped,
      killSwitch: settings.killSwitch,
    };
  } catch (err) {
    logger.error('panel_bootstrap_failed', { error: err });
    return { ok: false, error: 'Could not initialize Dry Run panel.' };
  }
});

panelResolver.define('panelRehearseCurrentIssue', async ({ context, payload }) => {
  try {
    await ensureMigrationsRun();
    const req = (payload ?? {}) as {
      scopeId?: string;
      overrideDraft?: { issueKey: string; summary: string; description: string };
    };
    if (!req.scopeId) {
      return { ok: false, error: 'Review scope ID is required.' };
    }

    const scope = await repos.scopes.getById(req.scopeId);
    if (!scope) {
      return { ok: false, error: 'Selected review scope was not found.' };
    }

    let submission: SubmissionInput;
    if (req.overrideDraft) {
      submission = {
        scopeId: scope.id,
        issueKey: req.overrideDraft.issueKey,
        summary: req.overrideDraft.summary,
        description: req.overrideDraft.description,
      };
    } else {
      const issueKey = (context.extension as { issue?: { key?: string } })?.issue?.key;
      if (!issueKey) {
        return { ok: false, error: 'No Jira issue context available.' };
      }
      const loaded = await loadIssueContextAsUser(issueKey);
      if (!loaded) {
        return { ok: false, error: 'Could not read current issue with your Jira permissions.' };
      }
      submission = {
        scopeId: scope.id,
        issueKey: loaded.issueKey,
        summary: loaded.summary,
        description: loaded.description,
        linkedConfluenceText: loaded.linkedConfluenceText,
      };
    }

    const result = await rehearseSubmission(repos, llmGateway, submission, {
      visibilityChecker: scope.isSample ? undefined : asUserCitationVisibility,
    });
    return { ok: true, result };
  } catch (err) {
    logger.error('panel_rehearsal_failed', { error: err });
    return { ok: false, error: 'Could not complete Dry Run rehearsal.' };
  }
});

panelResolver.define('panelLoadSampleData', async () => {
  try {
    await ensureMigrationsRun();
    const summary = await loadSampleData(repos);
    return { ok: true, scopeId: summary.scopeId, summary };
  } catch (err) {
    logger.error('panel_sample_load_failed', { error: err });
    return { ok: false, error: 'Could not load sample data.' };
  }
});

export const panelHandler = panelResolver.getDefinitions();

// --- Jira Project Workspace Resolvers (Playbooks, Backtest, Onboarding Wizard) ---

workspaceResolver.define('getWorkspaceData', async ({ context, payload }) => {
  try {
    await ensureMigrationsRun();
    const requestedScopeId = (payload as { scopeId?: string } | undefined)?.scopeId;
    const projectKey = (context.extension as { project?: { key?: string } })?.project?.key ?? '';
    const settings = await repos.settings.getOrCreateDefault();
    const scopes = await repos.scopes.list();
    const spendSummary = await repos.spendLedger.getSummary(settings, 1);

    const projectMatch = projectKey
      ? scopes.find((s) => s.projectKey.toUpperCase() === projectKey.toUpperCase())
      : undefined;
    const selectedScopeId =
      (requestedScopeId && scopes.some((s) => s.id === requestedScopeId) ? requestedScopeId : null) ??
      projectMatch?.id ??
      scopes[0]?.id ??
      null;

    const playbook = selectedScopeId ? await getPlaybookForScope(repos, selectedScopeId) : null;
    const backtest = selectedScopeId ? await repos.backtests.getLatestByScope(selectedScopeId) : null;

    return {
      ok: true,
      scopes,
      selectedScopeId,
      playbook,
      backtest,
      isCapped: spendSummary.isCapped,
    };
  } catch (err) {
    logger.error('workspace_load_failed', { error: err });
    return { ok: false, error: 'Could not load Dry Run workspace.' };
  }
});

workspaceResolver.define('workspaceLoadSampleData', async () => {
  try {
    await ensureMigrationsRun();
    const summary = await loadSampleData(repos);
    return { ok: true, scopeId: summary.scopeId, summary };
  } catch (err) {
    logger.error('workspace_sample_load_failed', { error: err });
    return { ok: false, error: 'Could not load sample data.' };
  }
});

workspaceResolver.define('workspaceRehearseDraft', async ({ payload }) => {
  try {
    await ensureMigrationsRun();
    const input = payload as Partial<SubmissionInput> | undefined;
    if (!input?.scopeId || !input?.summary) {
      return { ok: false, error: 'Scope ID and draft summary are required.' };
    }
    const scope = await repos.scopes.getById(input.scopeId);
    if (!scope) {
      return { ok: false, error: 'Review scope not found.' };
    }
    const result = await rehearseSubmission(
      repos,
      llmGateway,
      {
        scopeId: scope.id,
        issueKey: input.issueKey ?? 'DRAFT-1',
        summary: input.summary,
        description: input.description ?? '',
      },
      {
        visibilityChecker: scope.isSample ? undefined : asUserCitationVisibility,
      }
    );
    return { ok: true, result };
  } catch (err) {
    logger.error('workspace_rehearsal_failed', { error: err });
    return { ok: false, error: 'Could not complete draft rehearsal.' };
  }
});

export const workspaceHandler = workspaceResolver.getDefinitions();

// --- Reusable Rovo Agent & rovo:mcp Action Handlers ---

function buildActionDeps() {
  return {
    repos,
    gateway: llmGateway,
    visibilityChecker: asUserCitationVisibility,
    loadIssueContext: loadIssueContextAsUser,
  };
}

export async function getPlaybookActionHandler(payload: GetPlaybookInput) {
  await ensureMigrationsRun();
  return actionGetPlaybook(buildActionDeps(), payload ?? {});
}

export async function rehearseIssueActionHandler(payload: RehearseIssueActionInput) {
  await ensureMigrationsRun();
  return actionRehearseIssue(buildActionDeps(), payload ?? {});
}

export async function explainObjectionActionHandler(payload: ExplainObjectionInput) {
  await ensureMigrationsRun();
  return actionExplainObjection(buildActionDeps(), payload ?? { categoryQuery: '' });
}

export async function listTopReturnsActionHandler(payload: ListTopReturnsInput) {
  await ensureMigrationsRun();
  return actionListTopReturns(buildActionDeps(), payload ?? {});
}

// --- Teamwork Graph Connector Handlers (graph:connector) ---

export async function validateGraphConnectionHandler(event: {
  formData?: { jiraProjectKey?: string };
}) {
  return validateGraphConnectionConfig(event?.formData);
}

export async function onGraphConnectionChangeHandler(event: {
  eventType?: 'CREATED' | 'UPDATED' | 'DELETED';
  connectionId?: string;
}) {
  logger.info('graph_connection_changed', {
    eventType: event?.eventType ?? 'UNKNOWN',
  });
  return {
    acknowledged: true,
    eventType: event?.eventType ?? 'UNKNOWN',
  };
}

export async function graphTaskRunnerHandler(event: {
  connectionId?: string;
  formData?: { jiraProjectKey?: string };
}) {
  await ensureMigrationsRun();
  return publishPlaybooksToGraph(repos, event?.connectionId ?? '', {
    projectKeyFilter: event?.formData?.jiraProjectKey,
  });
}
