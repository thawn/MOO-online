import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export interface SchemaCliOptions {
  schemaPath: string;
}

/**
 * Resolve an explicit schema.sql input from CLI args or environment.
 *
 * Supported inputs:
 *   --schema path/to/schema.sql
 *   --schema=path/to/schema.sql
 *   MOOO_SCHEMA_PATH=path/to/schema.sql
 */
export function resolveSchemaPath(
  argv: readonly string[] = process.argv.slice(2),
  env: NodeJS.ProcessEnv = process.env
): SchemaCliOptions {
  let schemaArg: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--schema') {
      schemaArg = argv[i + 1];
      i++;
    } else if (arg.startsWith('--schema=')) {
      schemaArg = arg.slice('--schema='.length);
    }
  }

  schemaArg = schemaArg || env.MOOO_SCHEMA_PATH;
  if (!schemaArg) {
    throw new Error('Missing schema path. Pass --schema <path> (or set MOOO_SCHEMA_PATH).');
  }

  return { schemaPath: resolve(process.cwd(), schemaArg) };
}

export function readSchemaFile(schemaPath: string): string {
  return readFileSync(schemaPath, 'utf8');
}
