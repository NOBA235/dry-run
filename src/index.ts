/**
 * Forge function entrypoints for Dry Run.
 * Handlers stay thin: validate input -> delegate to repositories / src/lib -> return structured responses.
 */

import Resolver from '@forge/resolver';
import { ensureMigrationsRun, runMigrations } from './db/migrations';
import { createRepositories } from './db/repositories';
import { forgeSqlExecutor } from './db/sql-client';
import { FALLBACK_MODEL_RATES } from './lib/llm-gateway';
import { createLogger } from './lib/logger';
import type { CreateScopeInput, UpdateSettingsInput } from './lib/types';
import { validateCreateScopeInput, validateUpdateSettingsInput } from './lib/validation';

const logger = createLogger('handlers');
const repos = createRepositories(forgeSqlExecutor);
const adminResolver = new Resolver();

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

adminResolver.define('getAdminDashboard', async () => {
  try {
    await ensureMigrationsRun();
    const settings = await repos.settings.getOrCreateDefault();
    const scopes = await repos.scopes.list();
    const spendSummary = await repos.spendLedger.getSummary(settings, 15);
    return {
      ok: true,
      settings,
      scopes,
      spendSummary,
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
    logger.info('admin_scope_created', { scopeId: scope.id, projectKey: scope.projectKey });
    return { ok: true, scope, scopes };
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
    logger.info('admin_scope_updated', { scopeId: id, projectKey: updated.projectKey });
    return { ok: true, scope: updated, scopes };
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
    logger.info('admin_scope_deleted', { scopeId: id, deleted });
    return { ok: true, deleted, scopes };
  } catch (err) {
    logger.error('admin_scope_delete_failed', { error: err });
    return { ok: false, error: 'Failed to delete review scope.' };
  }
});

export const adminHandler = adminResolver.getDefinitions();
