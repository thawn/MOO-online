import { describe, it, expect } from 'vitest';
import {
  parseColonizableEnv,
  isEnvironmentColonizable,
  getEnvironmentTier,
} from '../colonization.js';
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

  it('returns true for safe environments regardless of colonizable list', () => {
    const p = player({ colonizable_env: [] });
    expect(isEnvironmentColonizable('terran', p)).toBe(true);
    expect(isEnvironmentColonizable('gaia', p)).toBe(true);
    expect(isEnvironmentColonizable('desert', p)).toBe(true);
  });

  it('returns false when harsh environment is not in the colonizable list', () => {
    const p = player({ colonizable_env: ['desert', 'terran', 'gaia'] });
    expect(isEnvironmentColonizable('toxic', p)).toBe(false);
  });

  it('returns true for harsh environment in colonizable list', () => {
    const p = player({ colonizable_env: ['toxic', 'inferno'] });
    expect(isEnvironmentColonizable('toxic', p)).toBe(true);
  });
});

describe('getEnvironmentTier', () => {
  it('classifies safe environments', () => {
    for (const env of ['desert', 'steppe', 'arid', 'ocean', 'terran', 'gaia']) {
      expect(getEnvironmentTier(env)).toBe('safe');
    }
  });

  it('classifies marginal environments', () => {
    for (const env of ['dead', 'tundra', 'barren', 'minimal']) {
      expect(getEnvironmentTier(env)).toBe('marginal');
    }
  });

  it('classifies harsh environments', () => {
    for (const env of ['radiated', 'toxic', 'inferno']) {
      expect(getEnvironmentTier(env)).toBe('harsh');
    }
  });

  it('classifies as safe when colonizableEnv includes the environment', () => {
    expect(getEnvironmentTier('toxic', ['toxic'])).toBe('safe');
    expect(getEnvironmentTier('barren', ['barren', 'minimal'])).toBe('safe');
    expect(getEnvironmentTier('radiated', ['radiated'])).toBe('safe');
  });
});
