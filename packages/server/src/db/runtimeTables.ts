import { RUNTIME_TABLES, type RuntimeTable } from '@mooo/shared';
import { TABLE_COLUMNS, TABLE_COLUMN_TYPES } from '@mooo/shared/types';

export { RUNTIME_TABLES, type RuntimeTable };

/** Column lists come from schema-derived generated types. */
export const RUNTIME_TABLE_COLUMNS = Object.fromEntries(
  RUNTIME_TABLES.map((table) => [table, TABLE_COLUMNS[table]])
) as Record<RuntimeTable, string[]>;

/** Column value kinds for snapshot normalization, derived from schema.sql. */
export const RUNTIME_TABLE_COLUMN_TYPES = Object.fromEntries(
  RUNTIME_TABLES.map((table) => [table, TABLE_COLUMN_TYPES[table]])
) as Record<RuntimeTable, Record<string, 'text' | 'number'>>;

/** Reverse dependency order for deletion. */
export const RUNTIME_TABLES_DELETE_ORDER: RuntimeTable[] = [...RUNTIME_TABLES].reverse();

export const AUTO_INCREMENT_RUNTIME_TABLES = new Set<RuntimeTable>(
  RUNTIME_TABLES.filter((table) => RUNTIME_TABLE_COLUMNS[table].includes('id'))
);
