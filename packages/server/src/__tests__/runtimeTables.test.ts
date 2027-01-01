import { describe, expect, it } from 'vitest';
import { TABLE_COLUMNS } from '@mooo/shared/types';
import {
  RUNTIME_TABLE_COLUMNS,
  RUNTIME_TABLE_COLUMN_TYPES,
  RUNTIME_TABLES,
} from '../db/runtimeTables.js';

const CONFIG_TABLES = [
  'species',
  'tech',
  'default_ship_designs',
  'ship_hull_sizes',
  'ship_components',
];

describe('runtime table metadata', () => {
  it('classifies every schema-emitted table as runtime or config', () => {
    const emitted = Object.keys(TABLE_COLUMNS).sort();
    const classified = [...RUNTIME_TABLES, ...CONFIG_TABLES].sort();
    expect(new Set(classified).size).toBe(classified.length);
    expect(classified).toEqual(emitted);
  });

  it('derives columns and value kinds for every runtime table', () => {
    for (const table of RUNTIME_TABLES) {
      expect(RUNTIME_TABLE_COLUMNS[table]).toEqual(TABLE_COLUMNS[table]);
      const types = RUNTIME_TABLE_COLUMN_TYPES[table];
      expect(Object.keys(types).sort()).toEqual([...TABLE_COLUMNS[table]].sort());
      for (const column of TABLE_COLUMNS[table]) {
        expect(['text', 'number']).toContain(types[column]);
      }
    }
  });
});
