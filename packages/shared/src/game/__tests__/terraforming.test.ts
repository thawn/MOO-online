import { describe, it, expect } from 'vitest';
import {
  ENVIRONMENTS,
  getEnvIndex,
  getNextEnvironment,
  getTerraformCost,
  getWorstTerraformableEnv,
  canTerraform,
  applyTerraforming,
} from '../terraforming.js';

describe('ENVIRONMENTS', () => {
  it('has 13 environments in order from worst to best', () => {
    expect(ENVIRONMENTS).toEqual([
      'radiated', 'toxic', 'inferno', 'dead', 'tundra', 'barren', 'minimal',
      'desert', 'steppe', 'arid', 'ocean', 'terran', 'gaia',
    ]);
  });
});

describe('getEnvIndex', () => {
  it('returns 0 for radiated (worst)', () => {
    expect(getEnvIndex('radiated')).toBe(0);
  });

  it('returns 12 for gaia (best)', () => {
    expect(getEnvIndex('gaia')).toBe(12);
  });

  it('returns -1 for unknown environment', () => {
    expect(getEnvIndex('unknown')).toBe(-1);
  });
});

describe('getNextEnvironment', () => {
  it('returns next better environment', () => {
    expect(getNextEnvironment('barren')).toBe('minimal');
    expect(getNextEnvironment('desert')).toBe('steppe');
    expect(getNextEnvironment('terran')).toBe('gaia');
  });

  it('returns null for gaia (already best)', () => {
    expect(getNextEnvironment('gaia')).toBeNull();
  });

  it('returns null for unknown environment', () => {
    expect(getNextEnvironment('unknown')).toBeNull();
  });
});

describe('getTerraformCost', () => {
  it('returns 400 for first terraform', () => {
    expect(getTerraformCost(0)).toBe(400);
  });

  it('returns 600 for second terraform', () => {
    expect(getTerraformCost(1)).toBe(600);
  });

  it('returns 800 for third terraform', () => {
    expect(getTerraformCost(2)).toBe(800);
  });

  it('scales linearly by 200', () => {
    expect(getTerraformCost(9)).toBe(2200);
  });
});

describe('getWorstTerraformableEnv', () => {
  it('returns empty string for level 0', () => {
    expect(getWorstTerraformableEnv(0)).toBe('');
  });

  it('returns minimal for level 1', () => {
    expect(getWorstTerraformableEnv(1)).toBe('minimal');
  });

  it('returns barren for level 2', () => {
    expect(getWorstTerraformableEnv(2)).toBe('barren');
  });

  it('returns radiated for level 7', () => {
    expect(getWorstTerraformableEnv(7)).toBe('radiated');
  });

  it('returns radiated for level beyond 7', () => {
    expect(getWorstTerraformableEnv(10)).toBe('radiated');
  });
});

describe('canTerraform', () => {
  it('returns false when level is 0', () => {
    expect(canTerraform('barren', 0)).toBe(false);
  });

  it('returns false for gaia at any level', () => {
    expect(canTerraform('gaia', 7)).toBe(false);
  });

  it('returns true when env matches the level', () => {
    expect(canTerraform('minimal', 1)).toBe(true);
    expect(canTerraform('barren', 2)).toBe(true);
    expect(canTerraform('dead', 4)).toBe(true);
  });

  it('returns true when env is better than the level', () => {
    expect(canTerraform('desert', 1)).toBe(true);
    expect(canTerraform('terran', 8)).toBe(true);
  });

  it('returns false for terran without gaia tech (level < 8)', () => {
    expect(canTerraform('terran', 0)).toBe(false);
    expect(canTerraform('terran', 1)).toBe(false);
    expect(canTerraform('terran', 7)).toBe(false);
    expect(canTerraform('terran', 8)).toBe(true);
  });

  it('returns false when env is worse than the level', () => {
    expect(canTerraform('barren', 1)).toBe(false);
    expect(canTerraform('dead', 2)).toBe(false);
    expect(canTerraform('radiated', 6)).toBe(false);
  });
});

describe('applyTerraforming', () => {
  it('accumulates progress without advancing when below threshold', () => {
    const result = applyTerraforming('barren', 0, 0, 300);
    expect(result.environment).toBe('barren');
    expect(result.terraformProgress).toBe(300);
    expect(result.terraformCount).toBe(0);
    expect(result.advanced).toBe(false);
  });

  it('advances environment when progress meets threshold', () => {
    const result = applyTerraforming('barren', 0, 0, 400);
    expect(result.environment).toBe('minimal');
    expect(result.terraformProgress).toBe(0);
    expect(result.terraformCount).toBe(1);
    expect(result.advanced).toBe(true);
  });

  it('keeps overflow when advancing', () => {
    const result = applyTerraforming('barren', 0, 0, 550);
    expect(result.environment).toBe('minimal');
    expect(result.terraformProgress).toBe(150);
    expect(result.terraformCount).toBe(1);
    expect(result.advanced).toBe(true);
  });

  it('respects escalating cost per planet', () => {
    // First step: cost 400
    let result = applyTerraforming('barren', 0, 0, 400);
    expect(result.environment).toBe('minimal');
    expect(result.terraformCount).toBe(1);
    expect(result.terraformProgress).toBe(0);

    // Second step: cost 600 — progress 0 + surplus 500 should not advance
    result = applyTerraforming(result.environment, result.terraformProgress, result.terraformCount, 500);
    expect(result.environment).toBe('minimal');
    expect(result.terraformProgress).toBe(500);
    expect(result.terraformCount).toBe(1);
    expect(result.advanced).toBe(false);

    // Add more: 100 more to meet 600
    result = applyTerraforming(result.environment, result.terraformProgress, result.terraformCount, 100);
    expect(result.environment).toBe('desert');
    expect(result.terraformProgress).toBe(0);
    expect(result.terraformCount).toBe(2);
    expect(result.advanced).toBe(true);
  });

  it('stops at gaia', () => {
    const result = applyTerraforming('gaia', 0, 0, 1000);
    expect(result.environment).toBe('gaia');
    expect(result.advanced).toBe(false);
  });

  it('advances terran to gaia with gaia tech (level 8)', () => {
    const result = applyTerraforming('terran', 0, 0, 1000, 8);
    expect(result.environment).toBe('gaia');
    expect(result.advanced).toBe(true);
    expect(result.terraformProgress).toBe(600);
  });

  it('stops at terran without gaia tech (level < 8)', () => {
    const result = applyTerraforming('terran', 0, 0, 1000, 7);
    expect(result.environment).toBe('terran');
    expect(result.advanced).toBe(false);
    expect(result.terraformProgress).toBe(1000);
  });

  it('can advance multiple steps if surplus is large enough', () => {
    // cost 400 + cost 600 = 1000 total
    const result = applyTerraforming('barren', 0, 0, 1000);
    expect(result.environment).toBe('desert');
    expect(result.terraformProgress).toBe(0);
    expect(result.terraformCount).toBe(2);
    expect(result.advanced).toBe(true);
  });

  it('preserves existing progress', () => {
    const result = applyTerraforming('barren', 200, 0, 300);
    expect(result.environment).toBe('minimal');
    expect(result.terraformProgress).toBe(100);
    expect(result.terraformCount).toBe(1);
    expect(result.advanced).toBe(true);
  });
});
