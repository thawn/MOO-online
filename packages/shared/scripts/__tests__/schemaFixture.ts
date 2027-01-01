import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSchemaFile } from '../schemaInput.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export const REAL_SCHEMA_PATH = resolve(__dirname, '../../../server/db/schema.sql');
export const REAL_SCHEMA_SQL = readSchemaFile(REAL_SCHEMA_PATH);
