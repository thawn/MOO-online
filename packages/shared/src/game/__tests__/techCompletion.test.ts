import { describe, it, expect } from 'vitest';
import {
  computeCompletionChance,
  simulateTechCompletion,
  accumulateTechProgress,
  processTechCompletion,
  processCategoryLevelCompletion,
} from '../techCompletion.js';
import type { Tech } from '../../types/tech.js';

describe('computeCompletionChance', () => {
  it('returns 0.5 when progress equals cost', () => {
    expect(computeCompletionChance(100, 100, 0.1)).toBe(0.5);
  });

  it('approaches 1 as progress far exceeds cost', () => {
    const chance = computeCompletionChance(300, 100, 0.1);
    expect(chance).toBeCloseTo(1, 5);
  });

  it('approaches 0 as progress is far below cost', () => {
    const chance = computeCompletionChance(-100, 100, 0.1);
    expect(chance).toBeCloseTo(0, 5);
  });

  it('returns near 0 at progress = 0 (very small but not exactly 0)', () => {
    const chance = computeCompletionChance(0, 100, 0.1);
    expect(chance).toBeGreaterThan(0);
    expect(chance).toBeLessThan(0.001);
  });

  it('returns very small but nonzero at 80% of cost (early completion possible)', () => {
    const chance = computeCompletionChance(80, 100, 0.1);
    expect(chance).toBeGreaterThan(0);
    expect(chance).toBeLessThan(0.001);
  });

  it('returns ~2% at 90% of cost', () => {
    const chance = computeCompletionChance(90, 100, 0.1);
    expect(chance).toBeGreaterThan(0.01);
    expect(chance).toBeLessThan(0.03);
  });

  it('returns high but not 100% at 120% of cost', () => {
    const chance = computeCompletionChance(120, 100, 0.1);
    expect(chance).toBeGreaterThan(0.99);
    expect(chance).toBeLessThan(1);
  });

  it('is monotonically increasing with progress', () => {
    const c1 = computeCompletionChance(25, 100, 0.1);
    const c2 = computeCompletionChance(50, 100, 0.1);
    const c3 = computeCompletionChance(75, 100, 0.1);
    expect(c1).toBeLessThan(c2);
    expect(c2).toBeLessThan(c3);
  });

  it('is inversely related to cost', () => {
    const c1 = computeCompletionChance(50, 100, 0.1);
    const c2 = computeCompletionChance(50, 30, 0.1);
    expect(c1).toBeLessThan(c2);
  });

  it('gives ~98% at cost + 10% (1σ)', () => {
    const chance = computeCompletionChance(110, 100, 0.1);
    expect(chance).toBeGreaterThanOrEqual(0.97);
    expect(chance).toBeLessThanOrEqual(0.99);
  });

  it('gives ~12% at cost - 5% (0.5σ)', () => {
    const chance = computeCompletionChance(95, 100, 0.1);
    expect(chance).toBeGreaterThanOrEqual(0.1);
    expect(chance).toBeLessThanOrEqual(0.15);
  });
});

describe('simulateTechCompletion', () => {
  it('always returns true when chance is 1', () => {
    const rng = () => 0.9;
    expect(simulateTechCompletion(1, rng)).toBe(true);
  });

  it('always returns false when chance is 0', () => {
    const rng = () => 0.1;
    expect(simulateTechCompletion(0, rng)).toBe(false);
  });

  it('returns true when rng value is below chance', () => {
    const rng = () => 0.3;
    expect(simulateTechCompletion(0.5, rng)).toBe(true);
  });

  it('returns false when rng value is above chance', () => {
    const rng = () => 0.9;
    expect(simulateTechCompletion(0.5, rng)).toBe(false);
  });

  it('uses default Math.random when rng not provided', () => {
    let passCount = 0;
    for (let i = 0; i < 1000; i++) {
      if (simulateTechCompletion(0.5)) passCount++;
    }
    expect(passCount).toBeGreaterThan(350);
    expect(passCount).toBeLessThan(650);
  });
});

describe('accumulateTechProgress', () => {
  it('adds zero when allocation is 0', () => {
    expect(accumulateTechProgress(10, 5, 0)).toBe(10);
  });

  it('adds full research when allocation is 100', () => {
    expect(accumulateTechProgress(10, 5, 100)).toBe(15);
  });

  it('adds proportional amount for partial allocation', () => {
    expect(accumulateTechProgress(0, 100, 20)).toBe(20);
    expect(accumulateTechProgress(0, 100, 50)).toBe(50);
  });

  it('accumulates over multiple calls', () => {
    let progress = 0;
    progress = accumulateTechProgress(progress, 10, 20);
    progress = accumulateTechProgress(progress, 10, 20);
    expect(progress).toBe(4);
  });
});

describe('processTechCompletion (single tech, backward compat)', () => {
  const makeTech = (overrides: Partial<Tech> = {}): Tech => ({
    id: 1,
    name: 'Test Tech',
    description: '',
    category: 'industry',
    level: 1,
    cost: 100,
    operation: 'multiply',
    target_table: 'players',
    target_column: 'gdp',
    target_value: '1.2',
    effect: '+20% GDP',
    ...overrides,
  });

  it('can complete even when progress is below cost (early completion)', () => {
    const result = processTechCompletion(makeTech(), 50, 0, 100, 0.1, () => 0);
    expect(result.completed).toBe(true);
    expect(result.progress).toBe(0);
    expect(result.completedTechNames).toEqual(['Test Tech']);
  });

  it('can fail even when progress exceeds cost', () => {
    const result = processTechCompletion(makeTech(), 200, 0, 100, 0.1, () => 1);
    expect(result.completed).toBe(false);
  });

  it('completes when progress exceeds cost and rng succeeds', () => {
    const tech = makeTech({
      operation: 'set',
      target_column: 'detection_range',
      target_value: '0.1',
    });
    const result = processTechCompletion(tech, 200, 0, 100, 0.1, () => 0);
    expect(result.completed).toBe(true);
    expect(result.progress).toBe(0);
    expect(result.completedTechNames).toEqual(['Test Tech']);
    expect(result.setUpdates).toEqual({ detection_range: '0.1' });
  });

  it('respects rng failure even when progress is very high', () => {
    const result = processTechCompletion(makeTech(), 500, 0, 100, 0.1, () => 1);
    expect(result.completed).toBe(false);
  });

  it('accumulates progress then resets on completion', () => {
    const result = processTechCompletion(makeTech(), 90, 10, 100, 0.1, () => 0);
    expect(result.completed).toBe(true);
    expect(result.progress).toBe(0);
  });

  it('handles set operation completion correctly', () => {
    const tech = makeTech({
      operation: 'set',
      target_column: 'max_ship_range',
      target_value: '0.15',
    });
    const result = processTechCompletion(tech, 200, 0, 100, 0.1, () => 0);
    expect(result.completed).toBe(true);
    expect(result.setUpdates).toEqual({ max_ship_range: '0.15' });
    expect(result.appendUpdates).toEqual([]);
  });

  it('handles append operation completion correctly', () => {
    const tech = makeTech({
      operation: 'append',
      target_column: 'research_points',
      target_value: '5',
    });
    const result = processTechCompletion(tech, 200, 0, 100, 0.1, () => 0);
    expect(result.completed).toBe(true);
    expect(result.appendUpdates).toEqual([{ column: 'research_points', value: '5' }]);
    expect(result.setUpdates).toBeNull();
  });

  it('resets progress to 0 on completion', () => {
    const result = processTechCompletion(makeTech(), 200, 0, 100, 0.1, () => 0);
    expect(result.completed).toBe(true);
    expect(result.progress).toBe(0);
  });

  it('returns accumulated progress on non-completion', () => {
    const result = processTechCompletion(makeTech(), 50, 10, 50, 0.1, () => 1);
    expect(result.completed).toBe(false);
    expect(result.progress).toBe(55);
  });

  it('completes multiply operation with null updates', () => {
    const result = processTechCompletion(makeTech(), 200, 0, 100, 0.1, () => 0);
    expect(result.completed).toBe(true);
    expect(result.setUpdates).toBeNull();
    expect(result.appendUpdates).toEqual([]);
  });

  it('completes unmask operation as no-op', () => {
    const tech = makeTech({
      operation: 'unmask',
      target_column: 'tech_name',
      target_value: 'weapon_missile',
    });
    const result = processTechCompletion(tech, 200, 0, 100, 0.1, () => 0);
    expect(result.completed).toBe(true);
    expect(result.setUpdates).toBeNull();
    expect(result.appendUpdates).toEqual([]);
  });

  it('returns completionChance in result on completion', () => {
    const result = processTechCompletion(makeTech(), 100, 0, 100, 0.1, () => 0);
    expect(result.completed).toBe(true);
    expect(result.completionChance).toBe(0.5);
  });

  it('returns completionChance 0 on non-completion', () => {
    const result = processTechCompletion(makeTech(), 100, 0, 100, 0.1, () => 1);
    expect(result.completed).toBe(false);
    expect(result.completionChance).toBe(0);
  });
});

describe('processCategoryLevelCompletion', () => {
  const makeTech = (id: number, name: string, overrides: Partial<Tech> = {}): Tech => ({
    id,
    name,
    description: '',
    category: 'industry',
    level: 1,
    cost: 50,
    operation: 'multiply',
    target_table: 'players',
    target_column: 'gdp',
    target_value: '1.2',
    effect: 'test',
    ...overrides,
  });

  it('completes when progress == level cost', () => {
    const techs = [makeTech(1, 'Tech A', { cost: 50 }), makeTech(2, 'Tech B', { cost: 50 })];
    const result = processCategoryLevelCompletion(techs, 2, 50, 50, 0, 100, 0.1, () => 0);
    expect(result.completed).toBe(true);
    expect(result.completedTechNames).toEqual(['Tech A', 'Tech B']);
  });

  it('merges set updates from multiple techs', () => {
    const techs = [
      makeTech(1, 'Tech A', {
        operation: 'set',
        target_column: 'detection_range',
        target_value: '0.1',
      }),
      makeTech(2, 'Tech B', { operation: 'set', target_column: 'ftl_speed', target_value: '0.05' }),
    ];
    const result = processCategoryLevelCompletion(techs, 2, 50, 50, 0, 100, 0.1, () => 0);
    expect(result.completed).toBe(true);
    expect(result.setUpdates).toEqual({ detection_range: '0.1', ftl_speed: '0.05' });
  });

  it('collects append updates from multiple techs', () => {
    const techs = [
      makeTech(1, 'Tech A', {
        operation: 'append',
        target_column: 'colonizable_env',
        target_value: 'barren',
      }),
      makeTech(2, 'Tech B', {
        operation: 'append',
        target_column: 'colonizable_env',
        target_value: 'dead',
      }),
    ];
    const result = processCategoryLevelCompletion(techs, 3, 50, 50, 0, 100, 0.1, () => 0);
    expect(result.completed).toBe(true);
    expect(result.appendUpdates).toEqual([
      { column: 'colonizable_env', value: 'barren' },
      { column: 'colonizable_env', value: 'dead' },
    ]);
  });

  it('mixes multiply (no-op), set, and append in same level', () => {
    const techs = [
      makeTech(1, 'Tech A', { operation: 'multiply', target_column: 'gdp', target_value: '1.2' }),
      makeTech(2, 'Tech B', { operation: 'set', target_column: 'ftl_speed', target_value: '0.05' }),
    ];
    const result = processCategoryLevelCompletion(techs, 2, 50, 50, 0, 100, 0.1, () => 0);
    expect(result.completed).toBe(true);
    expect(result.setUpdates).toEqual({ ftl_speed: '0.05' });
  });

  it('uses level cost for completion probability', () => {
    const techs = [makeTech(1, 'Tech A', { cost: 60 }), makeTech(2, 'Tech B', { cost: 40 })];
    // level cost = min(60, 40) = 40, progress at exactly 40 → 50%
    const result = processCategoryLevelCompletion(techs, 2, 40, 40, 0, 100, 0.1, () => 0);
    expect(result.completed).toBe(true);
    expect(result.completionChance).toBe(0.5);
  });
});

describe('curve shape', () => {
  it('smaller sigmaFraction produces sharper curve', () => {
    const cWide = computeCompletionChance(95, 100, 0.1);
    const cNarrow = computeCompletionChance(95, 100, 0.05);
    expect(cNarrow).toBeLessThan(cWide);
  });

  it('larger sigmaFraction produces wider curve', () => {
    const cNarrow = computeCompletionChance(95, 100, 0.1);
    const cWide = computeCompletionChance(95, 100, 0.2);
    expect(cWide).toBeGreaterThan(cNarrow);
  });
});
