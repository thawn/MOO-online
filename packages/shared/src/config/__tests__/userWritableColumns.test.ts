import { describe, it, expect } from 'vitest';
import { isWritableColumn, USER_WRITABLE_COLUMNS } from '../userWritableColumns.js';

describe('USER_WRITABLE_COLUMNS', () => {
  it('has expected tables', () => {
    expect(Object.keys(USER_WRITABLE_COLUMNS)).toEqual(['planets', 'stars', 'ships', 'players']);
  });
});

describe('isWritableColumn', () => {
  it('accepts valid planet columns', () => {
    expect(isWritableColumn('planets', 'name')).toBe(true);
    expect(isWritableColumn('planets', 'focus')).toBe(true);
    expect(isWritableColumn('planets', 'ecoResources')).toBe(true);
  });

  it('rejects invalid planet columns', () => {
    expect(isWritableColumn('planets', 'population')).toBe(false);
    expect(isWritableColumn('planets', 'nonexistent')).toBe(false);
  });

  it('accepts valid star columns', () => {
    expect(isWritableColumn('stars', 'name')).toBe(true);
  });

  it('rejects invalid star columns', () => {
    expect(isWritableColumn('stars', 'type')).toBe(false);
  });

  it('accepts valid ship columns', () => {
    expect(isWritableColumn('ships', 'name')).toBe(true);
    expect(isWritableColumn('ships', 'is_retreating')).toBe(true);
  });

  it('rejects invalid ship columns', () => {
    expect(isWritableColumn('ships', 'location_id')).toBe(false);
  });

  it('accepts valid player columns', () => {
    expect(isWritableColumn('players', 'empire_focus')).toBe(true);
  });

  it('rejects invalid player columns', () => {
    expect(isWritableColumn('players', 'gdp')).toBe(false);
  });
});
