/**
 * Thin typed wrapper over @forge/sql so repositories stay testable in unit tests
 * while executing real parameterized prepared statements in Forge runtime.
 */

import { sql, type UpdateQueryResponse } from '@forge/sql';

export type SqlParam = string | number | boolean | null;

export interface SqlExecutor {
  query<Row>(statement: string, params?: SqlParam[]): Promise<Row[]>;
  execute(statement: string, params?: SqlParam[]): Promise<{ affectedRows: number }>;
}

export const forgeSqlExecutor: SqlExecutor = {
  async query<Row>(statement: string, params: SqlParam[] = []): Promise<Row[]> {
    const stmt = sql.prepare<Row>(statement);
    if (params.length > 0) {
      stmt.bindParams(...params);
    }
    const result = await stmt.execute();
    return Array.isArray(result.rows) ? result.rows : [];
  },

  async execute(statement: string, params: SqlParam[] = []): Promise<{ affectedRows: number }> {
    const stmt = sql.prepare<UpdateQueryResponse>(statement);
    if (params.length > 0) {
      stmt.bindParams(...params);
    }
    const result = await stmt.execute();
    const affectedRows =
      result.rows && typeof result.rows === 'object' && 'affectedRows' in result.rows
        ? Number(result.rows.affectedRows)
        : 0;
    return { affectedRows };
  },
};
