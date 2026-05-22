import { describe, it, expect } from 'vitest';
import { parseColonizableEnv, isEnvironmentColonizable } from '../colonization.js';
import { player } from './fixtures.js';

describe('parseColonizableEnv', () => {
  it('parses a valid JSON array of strings', () => {
    const result = parseColonizableEnv('["desert","steppe","terran","gaia"]');
    expect(result).toEqual(['desert', 'steppe', 'terran', 'gaia']);
  });

  it('returns an empty array for empty JSON array', () => {
    const result = parseColonizableEnv('[]');
    expect(result).toEqual([]);
  });

  it('throws for non-array JSON', () => {
    expect(() => parseColonizableEnv('"terran"')).toThrow();
  });

  it('throws for invalid JSON', () => {
    expect(() => parseColonizableEnv('not json')).toThrow();
  });

  it('throws for array containing non-string items', () => {
    expect(() => parseColonizableEnv('[1,2,3]')).toThrow();
  });
});

describe('isEnvironmentColonizable', () => {
  it('returns true when environment is in the colonizable list', () => {
    const p = player({ colonizable_env: ['desert', 'terran', 'gaia'] });
    expect(isEnvironmentColonizable('terran', p)).toBe(true);
  });

  it('returns false when environment is not in the colonizable list', () => {
    const p = player({ colonizable_env: ['desert', 'terran', 'gaia'] });
    expect(isEnvironmentColonizable('toxic', p)).toBe(false);
  });

  it('returns false for empty colonizable list', () => {
    const p = player({ colonizable_env: [] });
    expect(isEnvironmentColonizable('terran', p)).toBe(false);
  });
});
