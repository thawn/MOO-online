import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

export const SCHEMA_PATH = resolve(__dirname, '../../server/db/schema.sql');

export function readSchemaSql(): string {
  return readFileSync(SCHEMA_PATH, 'utf8');
}

const DB_MANAGEMENT_RE =
  /^\s*(DROP\s+DATABASE|CREATE\s+DATABASE|CREATE\s+USER|GRANT\s+ALL|USE\s+\w)/i;

export function stripSchemaPreamble(sql: string): string {
  return sql
    .split('\n')
    .filter((line) => {
      if (/^\s*--/.test(line)) return false;
      if (DB_MANAGEMENT_RE.test(line)) return false;
      return true;
    })
    .join('\n');
}

export function splitSqlStatements(sql: string): string[] {
  return stripSchemaPreamble(sql)
    .split(';')
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
}

export function translateSchema(mysql: string): string[] {
  return stripSchemaPreamble(mysql)
    .replace(
      /\bid\s+INT\s+NOT\s+NULL\s+AUTO_INCREMENT\s+PRIMARY\s+KEY/gi,
      'id INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT'
    )
    .replace(/\bINSERT\s+IGNORE\s+INTO\b/gi, 'INSERT OR IGNORE INTO')
    .split(';')
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
}
