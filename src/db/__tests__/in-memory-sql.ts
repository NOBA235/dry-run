/**
 * Deterministic in-memory SqlExecutor for testing typed Forge SQL repositories
 * and the LLM gateway without a live Forge SQL database.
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

export class InMemorySqlExecutor implements SqlExecutor {
  readonly settings = new Map<string, StoredSettings>();
  readonly scopes = new Map<string, StoredScope>();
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
