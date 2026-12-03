/**
 * Typed Forge SQL repositories for Dry Run.
 * Uses strictly parameterized queries (? placeholders) and maps snake_case rows
 * into typed domain objects.
 */

import { randomUUID } from 'node:crypto';
import type { SqlExecutor } from './sql-client';
import type {
  AppSettings,
  CreateScopeInput,
  ReviewScope,
  SpendLedgerEntry,
  SpendPurpose,
  SpendStatus,
  SpendSummary,
  UpdateSettingsInput,
} from '../lib/types';
import {
  DEFAULT_BUDGET_CAP_USD,
  DEFAULT_BUDGET_PERIOD_END,
  DEFAULT_CLUSTERING_MODEL_ID,
  DEFAULT_MODEL_ID,
  DEFAULT_SUPPORT_THRESHOLD,
  DEFAULT_TOP_K,
} from '../lib/validation';

interface SettingsRow {
  id: 'default';
  budget_cap_usd: number;
  budget_period_end: string;
  kill_switch: number;
  default_model: string;
  clustering_model: string;
  support_threshold: number;
  top_k: number;
  sample_mode_enabled: number;
  updated_at: string;
}

interface ScopeRow {
  id: string;
  name: string;
  project_key: string;
  issue_types_json: string;
  review_queue_name: string;
  submitted_status: string;
  returned_status: string;
  approved_status: string;
  is_sample: number;
  created_at: string;
  updated_at: string;
}

interface SpendRow {
  id: string;
  purpose: SpendPurpose;
  scope_id: string | null;
  model: string;
  input_tokens: number;
  output_tokens: number;
  input_credits_per_1m: number;
  output_credits_per_1m: number;
  estimated_usd: number;
  status: SpendStatus;
  created_at: string;
}

interface SpendAggregateRow {
  total_usd: number | null;
  total_calls: number | null;
  total_input_tokens: number | null;
  total_output_tokens: number | null;
}

function mapSettings(row: SettingsRow): AppSettings {
  return {
    id: 'default',
    budgetCapUsd: Number(row.budget_cap_usd),
    budgetPeriodEnd: row.budget_period_end,
    killSwitch: Boolean(row.kill_switch),
    defaultModel: row.default_model,
    clusteringModel: row.clustering_model,
    supportThreshold: Number(row.support_threshold),
    topK: Number(row.top_k),
    sampleModeEnabled: Boolean(row.sample_mode_enabled),
    updatedAt: row.updated_at,
  };
}

function mapScope(row: ScopeRow): ReviewScope {
  let issueTypes: string[] = [];
  try {
    const parsed = JSON.parse(row.issue_types_json);
    if (Array.isArray(parsed)) issueTypes = parsed.map(String);
  } catch {
    issueTypes = [];
  }
  return {
    id: row.id,
    name: row.name,
    projectKey: row.project_key,
    issueTypes,
    reviewQueueName: row.review_queue_name,
    submittedStatus: row.submitted_status,
    returnedStatus: row.returned_status,
    approvedStatus: row.approved_status,
    isSample: Boolean(row.is_sample),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSpend(row: SpendRow): SpendLedgerEntry {
  return {
    id: row.id,
    purpose: row.purpose,
    scopeId: row.scope_id,
    model: row.model,
    inputTokens: Number(row.input_tokens),
    outputTokens: Number(row.output_tokens),
    inputCreditsPer1M: Number(row.input_credits_per_1m),
    outputCreditsPer1M: Number(row.output_credits_per_1m),
    estimatedUsd: Number(row.estimated_usd),
    status: row.status,
    createdAt: row.created_at,
  };
}

export class SettingsRepository {
  constructor(private readonly db: SqlExecutor) {}

  async getOrCreateDefault(): Promise<AppSettings> {
    const rows = await this.db.query<SettingsRow>(
      `SELECT id, budget_cap_usd, budget_period_end, kill_switch, default_model, clustering_model,
              support_threshold, top_k, sample_mode_enabled, updated_at
       FROM settings WHERE id = ?`,
      ['default']
    );
    if (rows.length > 0) {
      return mapSettings(rows[0]);
    }

    const now = new Date().toISOString();
    await this.db.execute(
      `INSERT INTO settings (
        id, budget_cap_usd, budget_period_end, kill_switch, default_model, clustering_model,
        support_threshold, top_k, sample_mode_enabled, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'default',
        DEFAULT_BUDGET_CAP_USD,
        DEFAULT_BUDGET_PERIOD_END,
        0,
        DEFAULT_MODEL_ID,
        DEFAULT_CLUSTERING_MODEL_ID,
        DEFAULT_SUPPORT_THRESHOLD,
        DEFAULT_TOP_K,
        0,
        now,
      ]
    );

    return {
      id: 'default',
      budgetCapUsd: DEFAULT_BUDGET_CAP_USD,
      budgetPeriodEnd: DEFAULT_BUDGET_PERIOD_END,
      killSwitch: false,
      defaultModel: DEFAULT_MODEL_ID,
      clusteringModel: DEFAULT_CLUSTERING_MODEL_ID,
      supportThreshold: DEFAULT_SUPPORT_THRESHOLD,
      topK: DEFAULT_TOP_K,
      sampleModeEnabled: false,
      updatedAt: now,
    };
  }

  async update(patch: UpdateSettingsInput): Promise<AppSettings> {
    const current = await this.getOrCreateDefault();
    const next: AppSettings = {
      ...current,
      ...patch,
      updatedAt: new Date().toISOString(),
    };

    await this.db.execute(
      `UPDATE settings
       SET budget_cap_usd = ?, budget_period_end = ?, kill_switch = ?,
           default_model = ?, clustering_model = ?, support_threshold = ?,
           top_k = ?, sample_mode_enabled = ?, updated_at = ?
       WHERE id = ?`,
      [
        next.budgetCapUsd,
        next.budgetPeriodEnd,
        next.killSwitch ? 1 : 0,
        next.defaultModel,
        next.clusteringModel,
        next.supportThreshold,
        next.topK,
        next.sampleModeEnabled ? 1 : 0,
        next.updatedAt,
        'default',
      ]
    );

    return next;
  }
}

export class ScopesRepository {
  constructor(private readonly db: SqlExecutor) {}

  async list(): Promise<ReviewScope[]> {
    const rows = await this.db.query<ScopeRow>(
      `SELECT id, name, project_key, issue_types_json, review_queue_name,
              submitted_status, returned_status, approved_status, is_sample, created_at, updated_at
       FROM scopes
       ORDER BY created_at DESC`
    );
    return rows.map(mapScope);
  }

  async getById(id: string): Promise<ReviewScope | null> {
    const rows = await this.db.query<ScopeRow>(
      `SELECT id, name, project_key, issue_types_json, review_queue_name,
              submitted_status, returned_status, approved_status, is_sample, created_at, updated_at
       FROM scopes WHERE id = ?`,
      [id]
    );
    return rows.length > 0 ? mapScope(rows[0]) : null;
  }

  async create(input: CreateScopeInput): Promise<ReviewScope> {
    const id = `scope_${randomUUID()}`;
    const now = new Date().toISOString();
    await this.db.execute(
      `INSERT INTO scopes (
        id, name, project_key, issue_types_json, review_queue_name,
        submitted_status, returned_status, approved_status, is_sample, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.name,
        input.projectKey,
        JSON.stringify(input.issueTypes),
        input.reviewQueueName,
        input.submittedStatus,
        input.returnedStatus,
        input.approvedStatus,
        input.isSample ? 1 : 0,
        now,
        now,
      ]
    );

    return {
      id,
      name: input.name,
      projectKey: input.projectKey,
      issueTypes: input.issueTypes,
      reviewQueueName: input.reviewQueueName,
      submittedStatus: input.submittedStatus,
      returnedStatus: input.returnedStatus,
      approvedStatus: input.approvedStatus,
      isSample: Boolean(input.isSample),
      createdAt: now,
      updatedAt: now,
    };
  }

  async update(id: string, input: CreateScopeInput): Promise<ReviewScope | null> {
    const existing = await this.getById(id);
    if (!existing) return null;

    const now = new Date().toISOString();
    await this.db.execute(
      `UPDATE scopes
       SET name = ?, project_key = ?, issue_types_json = ?, review_queue_name = ?,
           submitted_status = ?, returned_status = ?, approved_status = ?, is_sample = ?, updated_at = ?
       WHERE id = ?`,
      [
        input.name,
        input.projectKey,
        JSON.stringify(input.issueTypes),
        input.reviewQueueName,
        input.submittedStatus,
        input.returnedStatus,
        input.approvedStatus,
        input.isSample ? 1 : 0,
        now,
        id,
      ]
    );

    return {
      ...existing,
      ...input,
      isSample: Boolean(input.isSample),
      updatedAt: now,
    };
  }

  async delete(id: string): Promise<boolean> {
    const res = await this.db.execute(`DELETE FROM scopes WHERE id = ?`, [id]);
    return res.affectedRows > 0;
  }
}

export interface RecordSpendInput {
  purpose: SpendPurpose;
  scopeId?: string | null;
  model: string;
  inputTokens: number;
  outputTokens: number;
  inputCreditsPer1M: number;
  outputCreditsPer1M: number;
  estimatedUsd: number;
  status: SpendStatus;
}

export class SpendLedgerRepository {
  constructor(private readonly db: SqlExecutor) {}

  async record(input: RecordSpendInput): Promise<SpendLedgerEntry> {
    const id = `spend_${randomUUID()}`;
    const now = new Date().toISOString();
    await this.db.execute(
      `INSERT INTO spend_ledger (
        id, purpose, scope_id, model, input_tokens, output_tokens,
        input_credits_per_1m, output_credits_per_1m, estimated_usd, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.purpose,
        input.scopeId ?? null,
        input.model,
        input.inputTokens,
        input.outputTokens,
        input.inputCreditsPer1M,
        input.outputCreditsPer1M,
        input.estimatedUsd,
        input.status,
        now,
      ]
    );

    return {
      id,
      purpose: input.purpose,
      scopeId: input.scopeId ?? null,
      model: input.model,
      inputTokens: input.inputTokens,
      outputTokens: input.outputTokens,
      inputCreditsPer1M: input.inputCreditsPer1M,
      outputCreditsPer1M: input.outputCreditsPer1M,
      estimatedUsd: input.estimatedUsd,
      status: input.status,
      createdAt: now,
    };
  }

  async getTotalSpendUsd(): Promise<number> {
    const rows = await this.db.query<SpendAggregateRow>(
      `SELECT SUM(estimated_usd) AS total_usd,
              COUNT(*) AS total_calls,
              SUM(input_tokens) AS total_input_tokens,
              SUM(output_tokens) AS total_output_tokens
       FROM spend_ledger
       WHERE status = ?`,
      ['completed']
    );
    return Number((Number(rows[0]?.total_usd ?? 0)).toFixed(6));
  }

  async getSummary(settings: AppSettings, recentLimit = 10): Promise<SpendSummary> {
    const aggRows = await this.db.query<SpendAggregateRow>(
      `SELECT SUM(estimated_usd) AS total_usd,
              COUNT(*) AS total_calls,
              SUM(input_tokens) AS total_input_tokens,
              SUM(output_tokens) AS total_output_tokens
       FROM spend_ledger
       WHERE status = ?`,
      ['completed']
    );
    const recentRows = await this.db.query<SpendRow>(
      `SELECT id, purpose, scope_id, model, input_tokens, output_tokens,
              input_credits_per_1m, output_credits_per_1m, estimated_usd, status, created_at
       FROM spend_ledger
       ORDER BY created_at DESC
       LIMIT ?`,
      [recentLimit]
    );

    const totalUsd = Number(Number(aggRows[0]?.total_usd ?? 0).toFixed(6));
    const remainingUsd = Number(Math.max(0, settings.budgetCapUsd - totalUsd).toFixed(6));

    return {
      totalUsd,
      budgetCapUsd: settings.budgetCapUsd,
      remainingUsd,
      killSwitch: settings.killSwitch,
      isCapped: settings.killSwitch || totalUsd >= settings.budgetCapUsd,
      totalCalls: Number(aggRows[0]?.total_calls ?? 0),
      totalInputTokens: Number(aggRows[0]?.total_input_tokens ?? 0),
      totalOutputTokens: Number(aggRows[0]?.total_output_tokens ?? 0),
      recentEntries: recentRows.map(mapSpend),
    };
  }
}

export interface Repositories {
  settings: SettingsRepository;
  scopes: ScopesRepository;
  spendLedger: SpendLedgerRepository;
}

export function createRepositories(db: SqlExecutor): Repositories {
  return {
    settings: new SettingsRepository(db),
    scopes: new ScopesRepository(db),
    spendLedger: new SpendLedgerRepository(db),
  };
}
