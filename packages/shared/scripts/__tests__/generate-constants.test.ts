import { describe, it, expect } from 'vitest';
import { parseSchemaForConstants, generateConstants } from '../generate-constants.js';
import { readSchemaSql } from '../../src/schema.js';

describe('generateConstants', () => {
  it('derives terraform levels from schema tech rows', () => {
    const sql = `
      CREATE TABLE tech (name TEXT, category TEXT, level INT, target_column TEXT, target_value TEXT);
      INSERT INTO tech (name, category, level, target_column, target_value) VALUES
        ('Colony: Minimal', 'planetology', 2, 'colonizable_env', 'minimal'),
        ('Terraforming', 'planetology', 2, 'terraform_level', '1'),
        ('Colony: Barren', 'planetology', 3, 'colonizable_env', 'barren'),
        ('Terraforming II', 'planetology', 3, 'terraform_level', '2');
    `;
    const parsed = parseSchemaForConstants(sql);
    expect(parsed.terraformLevels).toEqual([
      { level: 0, worstEnv: '' },
      { level: 1, worstEnv: 'minimal' },
      { level: 2, worstEnv: 'barren' },
    ]);
    expect(generateConstants(parsed)).toContain('"minimal"');
  });

  it('parses real schema terraform mapping', () => {
    const parsed = parseSchemaForConstants(readSchemaSql());
    expect(parsed.terraformLevels.map((row) => row.worstEnv)).toEqual([
      '',
      'minimal',
      'barren',
      'tundra',
      'dead',
      'inferno',
      'toxic',
      'radiated',
      '',
    ]);
  });
});
