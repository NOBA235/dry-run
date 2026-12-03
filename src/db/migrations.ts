/**
 * Forge SQL schema migrations (MySQL / TiDB compatible).
 *
 * All DDL statements are idempotent (CREATE TABLE IF NOT EXISTS) and executed
 * sequentially via @forge/sql's migrationRunner.
 *
 * Privacy invariant: store Jira IDs and short paraphrases only — NEVER full
 * comment text or personal identifiers.
 */

import { migrationRunner } from '@forge/sql';

export interface MigrationDefinition {
  name: string;
  statement: string;
}

export const MIGRATIONS: readonly MigrationDefinition[] = [
  {
    name: 'v001_create_settings',
    statement: `
      CREATE TABLE IF NOT EXISTS settings (
        id VARCHAR(32) PRIMARY KEY,
        budget_cap_usd DOUBLE NOT NULL DEFAULT 15.0,
        budget_period_end VARCHAR(16) NOT NULL DEFAULT '2027-02-03',
        kill_switch TINYINT(1) NOT NULL DEFAULT 0,
        default_model VARCHAR(64) NOT NULL DEFAULT 'claude-haiku-5-5',
        clustering_model VARCHAR(64) NOT NULL DEFAULT 'claude-haiku-5-5',
        support_threshold INT NOT NULL DEFAULT 3,
        top_k INT NOT NULL DEFAULT 5,
        sample_mode_enabled TINYINT(1) NOT NULL DEFAULT 0,
        updated_at VARCHAR(40) NOT NULL
      )
    `,
  },
  {
    name: 'v002_create_scopes',
    statement: `
      CREATE TABLE IF NOT EXISTS scopes (
        id VARCHAR(64) PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        project_key VARCHAR(32) NOT NULL,
        issue_types_json TEXT NOT NULL,
        review_queue_name VARCHAR(100) NOT NULL,
        submitted_status VARCHAR(80) NOT NULL,
        returned_status VARCHAR(80) NOT NULL,
        approved_status VARCHAR(80) NOT NULL,
        is_sample TINYINT(1) NOT NULL DEFAULT 0,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        INDEX idx_scopes_project (project_key)
      )
    `,
  },
  {
    name: 'v003_create_cycles',
    statement: `
      CREATE TABLE IF NOT EXISTS cycles (
        id VARCHAR(64) PRIMARY KEY,
        scope_id VARCHAR(64) NOT NULL,
        issue_key VARCHAR(32) NOT NULL,
        cycle_number INT NOT NULL,
        submitted_at VARCHAR(40) NOT NULL,
        resolved_at VARCHAR(40) NULL,
        outcome VARCHAR(24) NOT NULL,
        is_sample TINYINT(1) NOT NULL DEFAULT 0,
        created_at VARCHAR(40) NOT NULL,
        UNIQUE KEY uq_cycle_scope_issue_num (scope_id, issue_key, cycle_number),
        INDEX idx_cycles_scope_outcome (scope_id, outcome)
      )
    `,
  },
  {
    name: 'v004_create_categories',
    statement: `
      CREATE TABLE IF NOT EXISTS categories (
        id VARCHAR(64) PRIMARY KEY,
        scope_id VARCHAR(64) NOT NULL,
        slug VARCHAR(80) NOT NULL,
        label VARCHAR(160) NOT NULL,
        severity VARCHAR(16) NOT NULL,
        fix_hint VARCHAR(320) NOT NULL,
        returned_cycle_count INT NOT NULL DEFAULT 0,
        total_returned_cycles INT NOT NULL DEFAULT 0,
        example_citations_json TEXT NOT NULL,
        is_sample TINYINT(1) NOT NULL DEFAULT 0,
        updated_at VARCHAR(40) NOT NULL,
        UNIQUE KEY uq_category_scope_slug (scope_id, slug),
        INDEX idx_categories_scope_count (scope_id, returned_cycle_count)
      )
    `,
  },
  {
    name: 'v005_create_objections',
    statement: `
      CREATE TABLE IF NOT EXISTS objections (
        id VARCHAR(64) PRIMARY KEY,
        scope_id VARCHAR(64) NOT NULL,
        cycle_id VARCHAR(64) NOT NULL,
        issue_key VARCHAR(32) NOT NULL,
        comment_id VARCHAR(64) NOT NULL,
        category_id VARCHAR(64) NULL,
        raw_category VARCHAR(120) NOT NULL,
        paraphrase VARCHAR(320) NOT NULL,
        severity VARCHAR(16) NOT NULL,
        evidence_needed VARCHAR(280) NOT NULL,
        prompt_version VARCHAR(32) NOT NULL,
        is_sample TINYINT(1) NOT NULL DEFAULT 0,
        created_at VARCHAR(40) NOT NULL,
        UNIQUE KEY uq_objection_cycle_comment_cat (cycle_id, comment_id, raw_category),
        INDEX idx_objections_scope (scope_id)
      )
    `,
  },
  {
    name: 'v006_create_checks',
    statement: `
      CREATE TABLE IF NOT EXISTS checks (
        id VARCHAR(64) PRIMARY KEY,
        scope_id VARCHAR(64) NOT NULL,
        issue_key VARCHAR(32) NOT NULL,
        issue_version_hash VARCHAR(64) NOT NULL,
        mode VARCHAR(32) NOT NULL,
        result_json TEXT NOT NULL,
        llm_cost_usd DOUBLE NOT NULL DEFAULT 0,
        created_at VARCHAR(40) NOT NULL,
        UNIQUE KEY uq_checks_scope_issue_hash (scope_id, issue_key, issue_version_hash)
      )
    `,
  },
  {
    name: 'v007_create_backtests',
    statement: `
      CREATE TABLE IF NOT EXISTS backtests (
        id VARCHAR(64) PRIMARY KEY,
        scope_id VARCHAR(64) NOT NULL,
        split_method VARCHAR(32) NOT NULL,
        is_approximate TINYINT(1) NOT NULL DEFAULT 1,
        approximate_reason VARCHAR(280) NULL,
        learn_cycles INT NOT NULL,
        test_cycles INT NOT NULL,
        support_threshold INT NOT NULL,
        top_k INT NOT NULL,
        true_positives INT NOT NULL,
        false_positives INT NOT NULL,
        false_negatives INT NOT NULL,
        recall DOUBLE NOT NULL,
        precision_score DOUBLE NOT NULL,
        is_sample TINYINT(1) NOT NULL DEFAULT 0,
        created_at VARCHAR(40) NOT NULL,
        INDEX idx_backtests_scope_created (scope_id, created_at)
      )
    `,
  },
  {
    name: 'v008_create_spend_ledger',
    statement: `
      CREATE TABLE IF NOT EXISTS spend_ledger (
        id VARCHAR(64) PRIMARY KEY,
        purpose VARCHAR(32) NOT NULL,
        scope_id VARCHAR(64) NULL,
        model VARCHAR(64) NOT NULL,
        input_tokens INT NOT NULL DEFAULT 0,
        output_tokens INT NOT NULL DEFAULT 0,
        input_credits_per_1m DOUBLE NOT NULL DEFAULT 0,
        output_credits_per_1m DOUBLE NOT NULL DEFAULT 0,
        estimated_usd DOUBLE NOT NULL DEFAULT 0,
        status VARCHAR(32) NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        INDEX idx_spend_created (created_at),
        INDEX idx_spend_status (status)
      )
    `,
  },
  {
    name: 'v009_create_backfill_jobs',
    statement: `
      CREATE TABLE IF NOT EXISTS backfill_jobs (
        id VARCHAR(64) PRIMARY KEY,
        scope_id VARCHAR(64) NOT NULL,
        status VARCHAR(24) NOT NULL,
        next_page_token TEXT NULL,
        processed_issues INT NOT NULL DEFAULT 0,
        cycles_upserted INT NOT NULL DEFAULT 0,
        eligible_comments_found INT NOT NULL DEFAULT 0,
        restricted_comments_skipped INT NOT NULL DEFAULT 0,
        attempt_count INT NOT NULL DEFAULT 0,
        last_error VARCHAR(320) NULL,
        started_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        completed_at VARCHAR(40) NULL,
        INDEX idx_backfill_scope_updated (scope_id, updated_at)
      )
    `,
  },
];

let migrationsAppliedInContainer = false;

export async function runMigrations(
  runner: Pick<typeof migrationRunner, 'enqueue' | 'run'> = migrationRunner
): Promise<string[]> {
  let chain = runner;
  for (const m of MIGRATIONS) {
    chain = chain.enqueue(m.name, m.statement);
  }
  const applied = await chain.run();
  migrationsAppliedInContainer = true;
  return applied;
}

export async function ensureMigrationsRun(): Promise<void> {
  if (migrationsAppliedInContainer) return;
  await runMigrations();
}
