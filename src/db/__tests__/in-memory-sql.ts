/**
 * Deterministic in-memory SqlExecutor for testing typed Forge SQL repositories,
 * LLM gateway, backfill, incremental sync, and sample loader without live Forge SQL.
 */

import type { SqlExecutor, SqlParam } from '../sql-client';

interface StoredSettings {
  id: string;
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

interface StoredScope {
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

interface StoredSpend {
  id: string;
  purpose: string;
  scope_id: string | null;
  model: string;
  input_tokens: number;
  output_tokens: number;
  input_credits_per_1m: number;
  output_credits_per_1m: number;
  estimated_usd: number;
  status: string;
  created_at: string;
}

interface StoredCycle {
  id: string;
  scope_id: string;
  issue_key: string;
  cycle_number: number;
  submitted_at: string;
  resolved_at: string | null;
  outcome: string;
  is_sample: number;
  created_at: string;
}

interface StoredBackfillJob {
  id: string;
  scope_id: string;
  status: string;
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

interface StoredCategory {
  id: string;
  scope_id: string;
  slug: string;
  label: string;
  severity: string;
  fix_hint: string;
  returned_cycle_count: number;
  total_returned_cycles: number;
  example_citations_json: string;
  is_sample: number;
  updated_at: string;
}

interface StoredObjection {
  id: string;
  scope_id: string;
  cycle_id: string;
  issue_key: string;
  comment_id: string;
  category_id: string | null;
  raw_category: string;
  paraphrase: string;
  severity: string;
  evidence_needed: string;
  prompt_version: string;
  is_sample: number;
  created_at: string;
}

interface StoredCheck {
  id: string;
  scope_id: string;
  issue_key: string;
  issue_version_hash: string;
  mode: string;
  result_json: string;
  llm_cost_usd: number;
  created_at: string;
}

interface StoredBacktest {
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

export class InMemorySqlExecutor implements SqlExecutor {
  readonly settings = new Map<string, StoredSettings>();
  readonly scopes = new Map<string, StoredScope>();
  readonly cycles = new Map<string, StoredCycle>(); // keyed by unique (scope_id, issue_key, cycle_number)
  readonly backfillJobs = new Map<string, StoredBackfillJob>();
  readonly categories = new Map<string, StoredCategory>(); // keyed by unique (scope_id, slug)
  readonly objections = new Map<string, StoredObjection>(); // keyed by unique (cycle_id, comment_id, raw_category)
  readonly checks = new Map<string, StoredCheck>(); // keyed by unique (scope_id, issue_key, hash)
  readonly backtests = new Map<string, StoredBacktest>();
  readonly spendLedger: StoredSpend[] = [];

  async query<Row>(statement: string, params: SqlParam[] = []): Promise<Row[]> {
    const sql = statement.replace(/\s+/g, ' ').trim();

    if (sql.includes('FROM settings WHERE id = ?')) {
      const row = this.settings.get(String(params[0]));
      return (row ? [{ ...row }] : []) as Row[];
    }

    if (sql.includes('FROM scopes ORDER BY created_at DESC')) {
      const list = [...this.scopes.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
      return list.map((r) => ({ ...r })) as Row[];
    }

    if (sql.includes('FROM scopes WHERE id = ?')) {
      const row = this.scopes.get(String(params[0]));
      return (row ? [{ ...row }] : []) as Row[];
    }

    if (sql.includes('FROM scopes WHERE project_key = ?')) {
      const pk = String(params[0]);
      return [...this.scopes.values()].filter((s) => s.project_key === pk).map((r) => ({ ...r })) as Row[];
    }

    if (sql.includes('FROM cycles WHERE scope_id = ?')) {
      const scopeId = String(params[0]);
      return [...this.cycles.values()]
        .filter((c) => c.scope_id === scopeId)
        .sort((a, b) => a.submitted_at.localeCompare(b.submitted_at))
        .map((r) => ({ ...r })) as Row[];
    }

    if (sql.includes('FROM backfill_jobs WHERE id = ?')) {
      const row = this.backfillJobs.get(String(params[0]));
      return (row ? [{ ...row }] : []) as Row[];
    }

    if (sql.includes('FROM backfill_jobs WHERE scope_id = ? ORDER BY updated_at DESC LIMIT ?')) {
      const scopeId = String(params[0]);
      const limit = Number(params[1] ?? 1);
      return [...this.backfillJobs.values()]
        .filter((j) => j.scope_id === scopeId)
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
        .slice(0, limit)
        .map((r) => ({ ...r })) as Row[];
    }

    if (sql.includes('FROM categories WHERE scope_id = ?')) {
      const scopeId = String(params[0]);
      return [...this.categories.values()]
        .filter((c) => c.scope_id === scopeId)
        .sort((a, b) => b.returned_cycle_count - a.returned_cycle_count)
        .map((r) => ({ ...r })) as Row[];
    }

    if (sql.includes('FROM objections WHERE scope_id = ?')) {
      const scopeId = String(params[0]);
      return [...this.objections.values()]
        .filter((o) => o.scope_id === scopeId)
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map((r) => ({ ...r })) as Row[];
    }

    if (sql.includes('FROM checks WHERE scope_id = ? AND issue_key = ? AND issue_version_hash = ?')) {
      const uniqueKey = `${String(params[0])}|${String(params[1])}|${String(params[2])}`;
      const row = this.checks.get(uniqueKey);
      return (row ? [{ ...row }] : []) as Row[];
    }

    if (sql.includes('FROM checks WHERE scope_id = ?')) {
      const scopeId = String(params[0]);
      return [...this.checks.values()]
        .filter((c) => c.scope_id === scopeId)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map((r) => ({ ...r })) as Row[];
    }

    if (sql.includes('FROM backtests WHERE scope_id = ? ORDER BY created_at DESC LIMIT ?')) {
      const scopeId = String(params[0]);
      const limit = Number(params[1] ?? 1);
      return [...this.backtests.values()]
        .filter((b) => b.scope_id === scopeId)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, limit)
        .map((r) => ({ ...r })) as Row[];
    }

    if (sql.includes('SUM(estimated_usd) AS total_usd') && sql.includes('FROM spend_ledger')) {
      const status = String(params[0]);
      const matching = this.spendLedger.filter((r) => r.status === status);
      return [
        {
          total_usd: matching.reduce((s, r) => s + r.estimated_usd, 0),
          total_calls: matching.length,
          total_input_tokens: matching.reduce((s, r) => s + r.input_tokens, 0),
          total_output_tokens: matching.reduce((s, r) => s + r.output_tokens, 0),
        },
      ] as Row[];
    }

    if (sql.includes('FROM spend_ledger ORDER BY created_at DESC LIMIT ?')) {
      const limit = Number(params[0] ?? 10);
      const list = [...this.spendLedger]
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, limit);
      return list.map((r) => ({ ...r })) as Row[];
    }

    throw new Error(`InMemorySqlExecutor: unsupported query: ${sql}`);
  }

  async execute(statement: string, params: SqlParam[] = []): Promise<{ affectedRows: number }> {
    const sql = statement.replace(/\s+/g, ' ').trim();

    if (sql.startsWith('INSERT INTO settings')) {
      const row: StoredSettings = {
        id: String(params[0]),
        budget_cap_usd: Number(params[1]),
        budget_period_end: String(params[2]),
        kill_switch: Number(params[3]),
        default_model: String(params[4]),
        clustering_model: String(params[5]),
        support_threshold: Number(params[6]),
        top_k: Number(params[7]),
        sample_mode_enabled: Number(params[8]),
        updated_at: String(params[9]),
      };
      this.settings.set(row.id, row);
      return { affectedRows: 1 };
    }

    if (sql.startsWith('UPDATE settings SET')) {
      const id = String(params[9]);
      const existing = this.settings.get(id);
      if (!existing) return { affectedRows: 0 };
      this.settings.set(id, {
        id,
        budget_cap_usd: Number(params[0]),
        budget_period_end: String(params[1]),
        kill_switch: Number(params[2]),
        default_model: String(params[3]),
        clustering_model: String(params[4]),
        support_threshold: Number(params[5]),
        top_k: Number(params[6]),
        sample_mode_enabled: Number(params[7]),
        updated_at: String(params[8]),
      });
      return { affectedRows: 1 };
    }

    if (sql.startsWith('INSERT INTO scopes')) {
      const row: StoredScope = {
        id: String(params[0]),
        name: String(params[1]),
        project_key: String(params[2]),
        issue_types_json: String(params[3]),
        review_queue_name: String(params[4]),
        submitted_status: String(params[5]),
        returned_status: String(params[6]),
        approved_status: String(params[7]),
        is_sample: Number(params[8]),
        created_at: String(params[9]),
        updated_at: String(params[10]),
      };
      this.scopes.set(row.id, row);
      return { affectedRows: 1 };
    }

    if (sql.startsWith('UPDATE scopes SET')) {
      const id = String(params[9]);
      const existing = this.scopes.get(id);
      if (!existing) return { affectedRows: 0 };
      this.scopes.set(id, {
        ...existing,
        name: String(params[0]),
        project_key: String(params[1]),
        issue_types_json: String(params[2]),
        review_queue_name: String(params[3]),
        submitted_status: String(params[4]),
        returned_status: String(params[5]),
        approved_status: String(params[6]),
        is_sample: Number(params[7]),
        updated_at: String(params[8]),
      });
      return { affectedRows: 1 };
    }

    if (sql.startsWith('DELETE FROM scopes WHERE id = ?')) {
      const deleted = this.scopes.delete(String(params[0]));
      return { affectedRows: deleted ? 1 : 0 };
    }

    if (sql.startsWith('INSERT INTO cycles')) {
      // Enforce UNIQUE (scope_id, issue_key, cycle_number)
      const uniqueKey = `${String(params[1])}|${String(params[2])}|${Number(params[3])}`;
      const existing = this.cycles.get(uniqueKey);
      this.cycles.set(uniqueKey, {
        id: existing?.id ?? String(params[0]),
        scope_id: String(params[1]),
        issue_key: String(params[2]),
        cycle_number: Number(params[3]),
        submitted_at: String(params[4]),
        resolved_at: params[5] === null ? null : String(params[5]),
        outcome: String(params[6]),
        is_sample: Number(params[7]),
        created_at: existing?.created_at ?? String(params[8]),
      });
      return { affectedRows: 1 };
    }

    if (sql.startsWith('INSERT INTO backfill_jobs')) {
      const row: StoredBackfillJob = {
        id: String(params[0]),
        scope_id: String(params[1]),
        status: String(params[2]),
        next_page_token: params[3] === null ? null : String(params[3]),
        processed_issues: Number(params[4]),
        cycles_upserted: Number(params[5]),
        eligible_comments_found: Number(params[6]),
        restricted_comments_skipped: Number(params[7]),
        attempt_count: Number(params[8]),
        last_error: params[9] === null ? null : String(params[9]),
        started_at: String(params[10]),
        updated_at: String(params[11]),
        completed_at: params[12] === null ? null : String(params[12]),
      };
      this.backfillJobs.set(row.id, row);
      return { affectedRows: 1 };
    }

    if (sql.startsWith('UPDATE backfill_jobs SET')) {
      const id = String(params[10]);
      const existing = this.backfillJobs.get(id);
      if (!existing) return { affectedRows: 0 };
      this.backfillJobs.set(id, {
        ...existing,
        status: String(params[0]),
        next_page_token: params[1] === null ? null : String(params[1]),
        processed_issues: Number(params[2]),
        cycles_upserted: Number(params[3]),
        eligible_comments_found: Number(params[4]),
        restricted_comments_skipped: Number(params[5]),
        attempt_count: Number(params[6]),
        last_error: params[7] === null ? null : String(params[7]),
        updated_at: String(params[8]),
        completed_at: params[9] === null ? null : String(params[9]),
      });
      return { affectedRows: 1 };
    }

    if (sql.startsWith('INSERT INTO categories')) {
      const uniqueKey = `${String(params[1])}|${String(params[2])}`;
      this.categories.set(uniqueKey, {
        id: String(params[0]),
        scope_id: String(params[1]),
        slug: String(params[2]),
        label: String(params[3]),
        severity: String(params[4]),
        fix_hint: String(params[5]),
        returned_cycle_count: Number(params[6]),
        total_returned_cycles: Number(params[7]),
        example_citations_json: String(params[8]),
        is_sample: Number(params[9]),
        updated_at: String(params[10]),
      });
      return { affectedRows: 1 };
    }

    if (sql.startsWith('DELETE FROM categories WHERE scope_id = ?')) {
      const scopeId = String(params[0]);
      let removed = 0;
      for (const [key, val] of this.categories.entries()) {
        if (val.scope_id === scopeId) {
          this.categories.delete(key);
          removed++;
        }
      }
      return { affectedRows: removed };
    }

    if (sql.startsWith('INSERT INTO objections')) {
      const uniqueKey = `${String(params[2])}|${String(params[4])}|${String(params[6])}`;
      const existing = this.objections.get(uniqueKey);
      this.objections.set(uniqueKey, {
        id: existing?.id ?? String(params[0]),
        scope_id: String(params[1]),
        cycle_id: String(params[2]),
        issue_key: String(params[3]),
        comment_id: String(params[4]),
        category_id: params[5] === null ? null : String(params[5]),
        raw_category: String(params[6]),
        paraphrase: String(params[7]),
        severity: String(params[8]),
        evidence_needed: String(params[9]),
        prompt_version: String(params[10]),
        is_sample: Number(params[11]),
        created_at: existing?.created_at ?? String(params[12]),
      });
      return { affectedRows: 1 };
    }

    if (sql.startsWith('UPDATE objections SET category_id = ? WHERE id = ?')) {
      const categoryId = String(params[0]);
      const id = String(params[1]);
      for (const [key, val] of this.objections.entries()) {
        if (val.id === id) {
          this.objections.set(key, { ...val, category_id: categoryId });
          return { affectedRows: 1 };
        }
      }
      return { affectedRows: 0 };
    }

    if (sql.startsWith('INSERT INTO checks')) {
      const uniqueKey = `${String(params[1])}|${String(params[2])}|${String(params[3])}`;
      this.checks.set(uniqueKey, {
        id: String(params[0]),
        scope_id: String(params[1]),
        issue_key: String(params[2]),
        issue_version_hash: String(params[3]),
        mode: String(params[4]),
        result_json: String(params[5]),
        llm_cost_usd: Number(params[6]),
        created_at: String(params[7]),
      });
      return { affectedRows: 1 };
    }

    if (sql.startsWith('INSERT INTO backtests')) {
      const id = String(params[0]);
      this.backtests.set(id, {
        id,
        scope_id: String(params[1]),
        split_method: String(params[2]),
        is_approximate: Number(params[3]),
        approximate_reason: params[4] === null ? null : String(params[4]),
        learn_cycles: Number(params[5]),
        test_cycles: Number(params[6]),
        support_threshold: Number(params[7]),
        top_k: Number(params[8]),
        true_positives: Number(params[9]),
        false_positives: Number(params[10]),
        false_negatives: Number(params[11]),
        recall: Number(params[12]),
        precision_score: Number(params[13]),
        is_sample: Number(params[14]),
        created_at: String(params[15]),
      });
      return { affectedRows: 1 };
    }

    if (sql.startsWith('INSERT INTO spend_ledger')) {
      this.spendLedger.push({
        id: String(params[0]),
        purpose: String(params[1]),
        scope_id: params[2] === null ? null : String(params[2]),
        model: String(params[3]),
        input_tokens: Number(params[4]),
        output_tokens: Number(params[5]),
        input_credits_per_1m: Number(params[6]),
        output_credits_per_1m: Number(params[7]),
        estimated_usd: Number(params[8]),
        status: String(params[9]),
        created_at: String(params[10]),
      });
      return { affectedRows: 1 };
    }

    throw new Error(`InMemorySqlExecutor: unsupported execute: ${sql}`);
  }
}
