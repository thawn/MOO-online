import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

export const SCHEMA_PATH = resolve(__dirname, '../../db/schema.sql');

export function readSchemaSql(): string {
  return readFileSync(SCHEMA_PATH, 'utf8');
}
