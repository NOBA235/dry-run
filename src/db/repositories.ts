/**
 * Typed Forge SQL repositories for Dry Run.
 * Uses strictly parameterized queries (? placeholders) and maps snake_case rows
 * into typed domain objects.
 */

import { createHash, randomUUID } from 'node:crypto';

function stableId(prefix: string, parts: Array<string | number>): string {
  const hash = createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 24);
  return `${prefix}_${hash}`;
}
import type { SqlExecutor } from './sql-client';
import type {
  AppSettings,
  BackfillJob,
  BackfillStatus,
  BacktestRun,
  CachedCheck,
  CitationRef,
  CreateScopeInput,
  CycleOutcome,
  ObjectionRecord,
  PlaybookCategory,
  RehearsalMode,
  ReviewCycle,
  ReviewScope,
  Severity,
  SpendLedgerEntry,
  SpendPurpose,
  SpendStatus,
  SpendSummary,
  UpdateSettingsInput,
  UpsertCycleInput,
  UpsertObjectionInput,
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

interface CycleRow {
  id: string;
  scope_id: string;
  issue_key: string;
  cycle_number: number;
  submitted_at: string;
  resolved_at: string | null;
  outcome: CycleOutcome;
  is_sample: number;
  created_at: string;
}

interface BackfillJobRow {
  id: string;
  scope_id: string;
  status: BackfillStatus;
  next_page_token: string | null;
  processed_issues: number;
  cycles_upserted: number;
  eligible_comments_found: number;
  restricted_comments_skipped: number;
  attempt_count: number;
  last_error: string | null;
  started_at: string;
  updated_at: string;
  completed_at: string | null;
}

interface CategoryRow {
  id: string;
  scope_id: string;
  slug: string;
  label: string;
  severity: Severity;
  fix_hint: string;
  returned_cycle_count: number;
  total_returned_cycles: number;
  example_citations_json: string;
  is_sample: number;
  updated_at: string;
}

interface ObjectionRow {
  id: string;
  scope_id: string;
  cycle_id: string;
  issue_key: string;
  comment_id: string;
  category_id: string | null;
  raw_category: string;
  paraphrase: string;
  severity: Severity;
  evidence_needed: string;
  prompt_version: string;
  is_sample: number;
  created_at: string;
}

interface CheckRow {
  id: string;
  scope_id: string;
  issue_key: string;
  issue_version_hash: string;
  mode: RehearsalMode;
  result_json: string;
  llm_cost_usd: number;
  created_at: string;
}

interface BacktestRow {
  id: string;
  scope_id: string;
  split_method: string;
  is_approximate: number;
  approximate_reason: string | null;
  learn_cycles: number;
  test_cycles: number;
  support_threshold: number;
  top_k: number;
  true_positives: number;
  false_positives: number;
  false_negatives: number;
  recall: number;
  precision_score: number;
  is_sample: number;
  created_at: string;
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

function mapCycle(row: CycleRow): ReviewCycle {
  return {
    id: row.id,
    scopeId: row.scope_id,
    issueKey: row.issue_key,
    cycleNumber: Number(row.cycle_number),
    submittedAt: row.submitted_at,
    resolvedAt: row.resolved_at,
    outcome: row.outcome,
    isSample: Boolean(row.is_sample),
    createdAt: row.created_at,
  };
}

function mapBackfillJob(row: BackfillJobRow): BackfillJob {
  return {
    id: row.id,
    scopeId: row.scope_id,
    status: row.status,
    nextPageToken: row.next_page_token,
    processedIssues: Number(row.processed_issues),
    cyclesUpserted: Number(row.cycles_upserted),
    eligibleCommentsFound: Number(row.eligible_comments_found),
    restrictedCommentsSkipped: Number(row.restricted_comments_skipped),
    attemptCount: Number(row.attempt_count),
    lastError: row.last_error,
    startedAt: row.started_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}

function mapCategory(row: CategoryRow): PlaybookCategory {
  let citations: CitationRef[] = [];
  try {
    const parsed = JSON.parse(row.example_citations_json);
    if (Array.isArray(parsed)) citations = parsed as CitationRef[];
  } catch {
    citations = [];
  }
  return {
    id: row.id,
    scopeId: row.scope_id,
    slug: row.slug,
    label: row.label,
    severity: row.severity,
    fixHint: row.fix_hint,
    returnedCycleCount: Number(row.returned_cycle_count),
    totalReturnedCycles: Number(row.total_returned_cycles),
    exampleCitations: citations,
    isSample: Boolean(row.is_sample),
    updatedAt: row.updated_at,
  };
}

function mapObjection(row: ObjectionRow): ObjectionRecord {
  return {
    id: row.id,
    scopeId: row.scope_id,
    cycleId: row.cycle_id,
    issueKey: row.issue_key,
    commentId: row.comment_id,
    categoryId: row.category_id,
    rawCategory: row.raw_category,
    paraphrase: row.paraphrase,
    severity: row.severity,
    evidenceNeeded: row.evidence_needed,
    promptVersion: row.prompt_version,
    isSample: Boolean(row.is_sample),
    createdAt: row.created_at,
  };
}

function mapCheck(row: CheckRow): CachedCheck {
  return {
    id: row.id,
    scopeId: row.scope_id,
    issueKey: row.issue_key,
    issueVersionHash: row.issue_version_hash,
    mode: row.mode,
    resultJson: row.result_json,
    llmCostUsd: Number(row.llm_cost_usd),
    createdAt: row.created_at,
  };
}

function mapBacktest(row: BacktestRow): BacktestRun {
  return {
    id: row.id,
    scopeId: row.scope_id,
    splitMethod: row.split_method,
    isApproximate: Boolean(row.is_approximate),
    approximateReason: row.approximate_reason,
    learnCycles: Number(row.learn_cycles),
    testCycles: Number(row.test_cycles),
    supportThreshold: Number(row.support_threshold),
    topK: Number(row.top_k),
    truePositives: Number(row.true_positives),
    falsePositives: Number(row.false_positives),
    falseNegatives: Number(row.false_negatives),
    recall: Number(row.recall),
    precisionScore: Number(row.precision_score),
    isSample: Boolean(row.is_sample),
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

  async findByProjectKey(projectKey: string): Promise<ReviewScope[]> {
    const rows = await this.db.query<ScopeRow>(
      `SELECT id, name, project_key, issue_types_json, review_queue_name,
              submitted_status, returned_status, approved_status, is_sample, created_at, updated_at
       FROM scopes WHERE project_key = ?`,
      [projectKey.toUpperCase()]
    );
    return rows.map(mapScope);
  }

  async create(input: CreateScopeInput, explicitId?: string): Promise<ReviewScope> {
    const id = explicitId ?? `scope_${randomUUID()}`;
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

  async upsertWithId(id: string, input: CreateScopeInput): Promise<ReviewScope> {
    const existing = await this.getById(id);
    if (existing) {
      const updated = await this.update(id, input);
      return updated ?? existing;
    }
    return this.create(input, id);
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

export class CyclesRepository {
  constructor(private readonly db: SqlExecutor) {}

  async upsert(input: UpsertCycleInput): Promise<ReviewCycle> {
    const id = stableId('cyc', [input.scopeId, input.issueKey, input.cycleNumber]);
    const now = new Date().toISOString();

    await this.db.execute(
      `INSERT INTO cycles (
        id, scope_id, issue_key, cycle_number, submitted_at, resolved_at, outcome, is_sample, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        submitted_at = VALUES(submitted_at),
        resolved_at = VALUES(resolved_at),
        outcome = VALUES(outcome),
        is_sample = VALUES(is_sample)`,
      [
        id,
        input.scopeId,
        input.issueKey,
        input.cycleNumber,
        input.submittedAt,
        input.resolvedAt,
        input.outcome,
        input.isSample ? 1 : 0,
        now,
      ]
    );

    return {
      id,
      scopeId: input.scopeId,
      issueKey: input.issueKey,
      cycleNumber: input.cycleNumber,
      submittedAt: input.submittedAt,
      resolvedAt: input.resolvedAt,
      outcome: input.outcome,
      isSample: Boolean(input.isSample),
      createdAt: now,
    };
  }

  async listByScope(scopeId: string): Promise<ReviewCycle[]> {
    const rows = await this.db.query<CycleRow>(
      `SELECT id, scope_id, issue_key, cycle_number, submitted_at, resolved_at, outcome, is_sample, created_at
       FROM cycles
       WHERE scope_id = ?
       ORDER BY submitted_at ASC`,
      [scopeId]
    );
    return rows.map(mapCycle);
  }
}

export class BackfillJobsRepository {
  constructor(private readonly db: SqlExecutor) {}

  async create(scopeId: string): Promise<BackfillJob> {
    const id = `bf_${randomUUID()}`;
    const now = new Date().toISOString();

    await this.db.execute(
      `INSERT INTO backfill_jobs (
        id, scope_id, status, next_page_token, processed_issues, cycles_upserted,
        eligible_comments_found, restricted_comments_skipped, attempt_count,
        last_error, started_at, updated_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, scopeId, 'queued', null, 0, 0, 0, 0, 0, null, now, now, null]
    );

    return {
      id,
      scopeId,
      status: 'queued',
      nextPageToken: null,
      processedIssues: 0,
      cyclesUpserted: 0,
      eligibleCommentsFound: 0,
      restrictedCommentsSkipped: 0,
      attemptCount: 0,
      lastError: null,
      startedAt: now,
      updatedAt: now,
      completedAt: null,
    };
  }

  async getById(id: string): Promise<BackfillJob | null> {
    const rows = await this.db.query<BackfillJobRow>(
      `SELECT id, scope_id, status, next_page_token, processed_issues, cycles_upserted,
              eligible_comments_found, restricted_comments_skipped, attempt_count,
              last_error, started_at, updated_at, completed_at
       FROM backfill_jobs WHERE id = ?`,
      [id]
    );
    return rows.length > 0 ? mapBackfillJob(rows[0]) : null;
  }

  async getLatestByScope(scopeId: string): Promise<BackfillJob | null> {
    const rows = await this.db.query<BackfillJobRow>(
      `SELECT id, scope_id, status, next_page_token, processed_issues, cycles_upserted,
              eligible_comments_found, restricted_comments_skipped, attempt_count,
              last_error, started_at, updated_at, completed_at
       FROM backfill_jobs WHERE scope_id = ? ORDER BY updated_at DESC LIMIT ?`,
      [scopeId, 1]
    );
    return rows.length > 0 ? mapBackfillJob(rows[0]) : null;
  }

  async updateProgress(
    id: string,
    patch: {
      status: BackfillStatus;
      nextPageToken: string | null;
      processedIssues: number;
      cyclesUpserted: number;
      eligibleCommentsFound: number;
      restrictedCommentsSkipped: number;
      attemptCount: number;
      lastError: string | null;
      completedAt?: string | null;
    }
  ): Promise<BackfillJob | null> {
    const existing = await this.getById(id);
    if (!existing) return null;

    const now = new Date().toISOString();
    const completedAt = patch.completedAt !== undefined ? patch.completedAt : existing.completedAt;

    await this.db.execute(
      `UPDATE backfill_jobs
       SET status = ?, next_page_token = ?, processed_issues = ?, cycles_upserted = ?,
           eligible_comments_found = ?, restricted_comments_skipped = ?, attempt_count = ?,
           last_error = ?, updated_at = ?, completed_at = ?
       WHERE id = ?`,
      [
        patch.status,
        patch.nextPageToken,
        patch.processedIssues,
        patch.cyclesUpserted,
        patch.eligibleCommentsFound,
        patch.restrictedCommentsSkipped,
        patch.attemptCount,
        patch.lastError,
        now,
        completedAt,
        id,
      ]
    );

    return {
      ...existing,
      ...patch,
      updatedAt: now,
      completedAt,
    };
  }
}

export interface UpsertCategoryInput {
  scopeId: string;
  slug: string;
  label: string;
  severity: Severity;
  fixHint: string;
  returnedCycleCount: number;
  totalReturnedCycles: number;
  exampleCitations: CitationRef[];
  isSample?: boolean;
}

export class CategoriesRepository {
  constructor(private readonly db: SqlExecutor) {}

  async upsert(input: UpsertCategoryInput): Promise<PlaybookCategory> {
    const id = stableId('cat', [input.scopeId, input.slug]);
    const now = new Date().toISOString();

    await this.db.execute(
      `INSERT INTO categories (
        id, scope_id, slug, label, severity, fix_hint,
        returned_cycle_count, total_returned_cycles, example_citations_json, is_sample, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        label = VALUES(label),
        severity = VALUES(severity),
        fix_hint = VALUES(fix_hint),
        returned_cycle_count = VALUES(returned_cycle_count),
        total_returned_cycles = VALUES(total_returned_cycles),
        example_citations_json = VALUES(example_citations_json),
        is_sample = VALUES(is_sample),
        updated_at = VALUES(updated_at)`,
      [
        id,
        input.scopeId,
        input.slug,
        input.label,
        input.severity,
        input.fixHint,
        input.returnedCycleCount,
        input.totalReturnedCycles,
        JSON.stringify(input.exampleCitations),
        input.isSample ? 1 : 0,
        now,
      ]
    );

    return {
      id,
      scopeId: input.scopeId,
      slug: input.slug,
      label: input.label,
      severity: input.severity,
      fixHint: input.fixHint,
      returnedCycleCount: input.returnedCycleCount,
      totalReturnedCycles: input.totalReturnedCycles,
      exampleCitations: input.exampleCitations,
      isSample: Boolean(input.isSample),
      updatedAt: now,
    };
  }

  async listByScope(scopeId: string): Promise<PlaybookCategory[]> {
    const rows = await this.db.query<CategoryRow>(
      `SELECT id, scope_id, slug, label, severity, fix_hint,
              returned_cycle_count, total_returned_cycles, example_citations_json, is_sample, updated_at
       FROM categories
       WHERE scope_id = ?
       ORDER BY returned_cycle_count DESC`,
      [scopeId]
    );
    return rows.map(mapCategory);
  }

  async deleteByScope(scopeId: string): Promise<number> {
    const res = await this.db.execute(`DELETE FROM categories WHERE scope_id = ?`, [scopeId]);
    return res.affectedRows;
  }
}

export class ObjectionsRepository {
  constructor(private readonly db: SqlExecutor) {}

  async upsert(input: UpsertObjectionInput): Promise<ObjectionRecord> {
    const rawCat = input.rawCategory.slice(0, 120);
    const id = stableId('obj', [input.cycleId, input.commentId, rawCat.toLowerCase()]);
    const now = new Date().toISOString();

    await this.db.execute(
      `INSERT INTO objections (
        id, scope_id, cycle_id, issue_key, comment_id, category_id,
        raw_category, paraphrase, severity, evidence_needed, prompt_version, is_sample, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        category_id = VALUES(category_id),
        paraphrase = VALUES(paraphrase),
        severity = VALUES(severity),
        evidence_needed = VALUES(evidence_needed),
        prompt_version = VALUES(prompt_version),
        is_sample = VALUES(is_sample)`,
      [
        id,
        input.scopeId,
        input.cycleId,
        input.issueKey,
        input.commentId,
        input.categoryId ?? null,
        input.rawCategory.slice(0, 120),
        input.paraphrase.slice(0, 300),
        input.severity,
        input.evidenceNeeded.slice(0, 260),
        input.promptVersion,
        input.isSample ? 1 : 0,
        now,
      ]
    );

    return {
      id,
      scopeId: input.scopeId,
      cycleId: input.cycleId,
      issueKey: input.issueKey,
      commentId: input.commentId,
      categoryId: input.categoryId ?? null,
      rawCategory: input.rawCategory.slice(0, 120),
      paraphrase: input.paraphrase.slice(0, 300),
      severity: input.severity,
      evidenceNeeded: input.evidenceNeeded.slice(0, 260),
      promptVersion: input.promptVersion,
      isSample: Boolean(input.isSample),
      createdAt: now,
    };
  }

  async listByScope(scopeId: string): Promise<ObjectionRecord[]> {
    const rows = await this.db.query<ObjectionRow>(
      `SELECT id, scope_id, cycle_id, issue_key, comment_id, category_id,
              raw_category, paraphrase, severity, evidence_needed, prompt_version, is_sample, created_at
       FROM objections
       WHERE scope_id = ?
       ORDER BY created_at ASC`,
      [scopeId]
    );
    return rows.map(mapObjection);
  }

  async updateCategoryId(objectionId: string, categoryId: string): Promise<void> {
    await this.db.execute(`UPDATE objections SET category_id = ? WHERE id = ?`, [
      categoryId,
      objectionId,
    ]);
  }
}

export interface UpsertCheckInput {
  scopeId: string;
  issueKey: string;
  issueVersionHash: string;
  mode: RehearsalMode;
  resultJson: string;
  llmCostUsd: number;
}

export class ChecksRepository {
  constructor(private readonly db: SqlExecutor) {}

  async upsert(input: UpsertCheckInput): Promise<CachedCheck> {
    const id = stableId('chk', [input.scopeId, input.issueKey, input.issueVersionHash]);
    const now = new Date().toISOString();

    await this.db.execute(
      `INSERT INTO checks (
        id, scope_id, issue_key, issue_version_hash, mode, result_json, llm_cost_usd, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        mode = VALUES(mode),
        result_json = VALUES(result_json),
        llm_cost_usd = VALUES(llm_cost_usd),
        created_at = VALUES(created_at)`,
      [
        id,
        input.scopeId,
        input.issueKey,
        input.issueVersionHash,
        input.mode,
        input.resultJson,
        input.llmCostUsd,
        now,
      ]
    );

    return {
      id,
      scopeId: input.scopeId,
      issueKey: input.issueKey,
      issueVersionHash: input.issueVersionHash,
      mode: input.mode,
      resultJson: input.resultJson,
      llmCostUsd: input.llmCostUsd,
      createdAt: now,
    };
  }

  async getByHash(
    scopeId: string,
    issueKey: string,
    issueVersionHash: string
  ): Promise<CachedCheck | null> {
    const rows = await this.db.query<CheckRow>(
      `SELECT id, scope_id, issue_key, issue_version_hash, mode, result_json, llm_cost_usd, created_at
       FROM checks
       WHERE scope_id = ? AND issue_key = ? AND issue_version_hash = ?
       LIMIT ?`,
      [scopeId, issueKey, issueVersionHash, 1]
    );
    return rows.length > 0 ? mapCheck(rows[0]) : null;
  }

  async listByScope(scopeId: string): Promise<CachedCheck[]> {
    const rows = await this.db.query<CheckRow>(
      `SELECT id, scope_id, issue_key, issue_version_hash, mode, result_json, llm_cost_usd, created_at
       FROM checks WHERE scope_id = ? ORDER BY created_at DESC`,
      [scopeId]
    );
    return rows.map(mapCheck);
  }
}

export interface UpsertBacktestInput {
  id: string;
  scopeId: string;
  splitMethod: string;
  isApproximate: boolean;
  approximateReason: string | null;
  learnCycles: number;
  testCycles: number;
  supportThreshold: number;
  topK: number;
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
  recall: number;
  precisionScore: number;
  isSample?: boolean;
}

export class BacktestsRepository {
  constructor(private readonly db: SqlExecutor) {}

  async upsert(input: UpsertBacktestInput): Promise<BacktestRun> {
    const now = new Date().toISOString();
    await this.db.execute(
      `INSERT INTO backtests (
        id, scope_id, split_method, is_approximate, approximate_reason,
        learn_cycles, test_cycles, support_threshold, top_k,
        true_positives, false_positives, false_negatives,
        recall, precision_score, is_sample, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        learn_cycles = VALUES(learn_cycles),
        test_cycles = VALUES(test_cycles),
        true_positives = VALUES(true_positives),
        false_positives = VALUES(false_positives),
        false_negatives = VALUES(false_negatives),
        recall = VALUES(recall),
        precision_score = VALUES(precision_score),
        created_at = VALUES(created_at)`,
      [
        input.id,
        input.scopeId,
        input.splitMethod,
        input.isApproximate ? 1 : 0,
        input.approximateReason,
        input.learnCycles,
        input.testCycles,
        input.supportThreshold,
        input.topK,
        input.truePositives,
        input.falsePositives,
        input.falseNegatives,
        input.recall,
        input.precisionScore,
        input.isSample ? 1 : 0,
        now,
      ]
    );

    return {
      ...input,
      isSample: Boolean(input.isSample),
      createdAt: now,
    };
  }

  async getLatestByScope(scopeId: string): Promise<BacktestRun | null> {
    const rows = await this.db.query<BacktestRow>(
      `SELECT id, scope_id, split_method, is_approximate, approximate_reason,
              learn_cycles, test_cycles, support_threshold, top_k,
              true_positives, false_positives, false_negatives,
              recall, precision_score, is_sample, created_at
       FROM backtests WHERE scope_id = ? ORDER BY created_at DESC LIMIT ?`,
      [scopeId, 1]
    );
    return rows.length > 0 ? mapBacktest(rows[0]) : null;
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
    return Number(Number(rows[0]?.total_usd ?? 0).toFixed(6));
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
  cycles: CyclesRepository;
  backfillJobs: BackfillJobsRepository;
  categories: CategoriesRepository;
  objections: ObjectionsRepository;
  checks: ChecksRepository;
  backtests: BacktestsRepository;
  spendLedger: SpendLedgerRepository;
}

export function createRepositories(db: SqlExecutor): Repositories {
  return {
    settings: new SettingsRepository(db),
    scopes: new ScopesRepository(db),
    cycles: new CyclesRepository(db),
    backfillJobs: new BackfillJobsRepository(db),
    categories: new CategoriesRepository(db),
    objections: new ObjectionsRepository(db),
    checks: new ChecksRepository(db),
    backtests: new BacktestsRepository(db),
    spendLedger: new SpendLedgerRepository(db),
  };
}
