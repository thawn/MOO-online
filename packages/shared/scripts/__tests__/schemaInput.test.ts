import { describe, it, expect } from 'vitest';
import { resolve } from 'node:path';
import { resolveSchemaPath } from '../schemaInput.js';

describe('resolveSchemaPath', () => {
  it('accepts --schema <path>', () => {
    expect(resolveSchemaPath(['--schema', 'db/schema.sql'], {})).toEqual({
      schemaPath: resolve(process.cwd(), 'db/schema.sql'),
    });
  });

  it('accepts --schema=<path>', () => {
    expect(resolveSchemaPath(['--schema=a/b.sql'], {})).toEqual({
      schemaPath: resolve(process.cwd(), 'a/b.sql'),
    });
  });

  it('accepts MOOO_SCHEMA_PATH', () => {
    expect(resolveSchemaPath([], { MOOO_SCHEMA_PATH: 'env.sql' })).toEqual({
      schemaPath: resolve(process.cwd(), 'env.sql'),
    });
  });

  it('throws when no schema input is provided', () => {
    expect(() => resolveSchemaPath([], {})).toThrow(/Missing schema path/);
  });
});
