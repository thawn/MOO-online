import { describe, it, expect } from 'vitest';
import {
  computeCompletionChance,
  simulateTechCompletion,
  computeTechEffect,
  accumulateTechProgress,
  processTechCompletion,
} from '../techCompletion.js';
import type { Tech, TechOperation } from '../../types/tech.js';

describe('computeCompletionChance', () => {
  it('returns 0 when progress is 0', () => {
    expect(computeCompletionChance(0, 100)).toBe(0);
  });

  it('approaches 1 as progress far exceeds cost', () => {
    const chance = computeCompletionChance(1000, 100);
    expect(chance).toBeCloseTo(1, 4);
  });

  it('returns ~0.632 when progress equals cost', () => {
    // 1 - exp(-1) ≈ 0.632
    expect(computeCompletionChance(100, 100)).toBeCloseTo(0.6321, 4);
  });

  it('is monotonically increasing with progress', () => {
    const c1 = computeCompletionChance(25, 100);
    const c2 = computeCompletionChance(50, 100);
    const c3 = computeCompletionChance(75, 100);
    expect(c1).toBeLessThan(c2);
    expect(c2).toBeLessThan(c3);
  });

  it('is inversely related to cost', () => {
    const c1 = computeCompletionChance(50, 100);
    const c2 = computeCompletionChance(50, 50);
    expect(c1).toBeLessThan(c2);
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

describe('computeTechEffect', () => {
  const makeTech = (op: TechOperation, col?: string, val?: string): Tech => ({
    id: 1,
    name: 'Test Tech',
    description: '',
    category: 'industry',
    level: 1,
    cost: 50,
    operation: op,
    target_table: 'players',
    target_column: col ?? 'detection_range',
    target_value: val ?? '0.1',
    effect: 'test effect',
  });

  it('returns column update for set operation', () => {
    const result = computeTechEffect(makeTech('set'));
    expect(result).not.toBeNull();
    expect(result!['detection_range']).toBe('0.1');
  });

  it('returns null for append operation', () => {
    expect(computeTechEffect(makeTech('append'))).toBeNull();
  });

  it('returns null for multiply operation', () => {
    expect(computeTechEffect(makeTech('multiply'))).toBeNull();
  });

  it('returns null for unmask operation', () => {
    expect(computeTechEffect(makeTech('unmask'))).toBeNull();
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

describe('processTechCompletion', () => {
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

  it('does not complete when progress is below cost even with rng=0', () => {
    const result = processTechCompletion(makeTech(), 50, 0, 100, () => 0);
    expect(result.completed).toBe(false);
    expect(result.progress).toBe(50);
    expect(result.completedTechName).toBeNull();
  });

  it('completes when progress exceeds cost and rng succeeds', () => {
    const tech = makeTech({
      operation: 'set',
      target_column: 'detection_range',
      target_value: '0.1',
    });
    const result = processTechCompletion(tech, 200, 0, 100, () => 0);
    expect(result.completed).toBe(true);
    expect(result.progress).toBe(0);
    expect(result.completedTechName).toBe('Test Tech');
    expect(result.setUpdates).toEqual({ detection_range: '0.1' });
  });

  it('respects rng failure even when progress exceeds cost', () => {
    const result = processTechCompletion(makeTech(), 200, 0, 100, () => 1);
    expect(result.completed).toBe(false);
  });

  it('accumulates progress then resets on completion', () => {
    const result = processTechCompletion(makeTech(), 90, 10, 100, () => 0);
    expect(result.completed).toBe(true);
    expect(result.progress).toBe(0);
  });

  it('handles set operation completion correctly', () => {
    const tech = makeTech({
      operation: 'set',
      target_column: 'max_ship_range',
      target_value: '0.15',
    });
    const result = processTechCompletion(tech, 200, 0, 100, () => 0);
    expect(result.completed).toBe(true);
    expect(result.setUpdates).toEqual({ max_ship_range: '0.15' });
    expect(result.appendUpdate).toBeNull();
  });

  it('handles append operation completion correctly', () => {
    const tech = makeTech({
      operation: 'append',
      target_column: 'research_points',
      target_value: '5',
    });
    const result = processTechCompletion(tech, 200, 0, 100, () => 0);
    expect(result.completed).toBe(true);
    expect(result.appendUpdate).toEqual({ column: 'research_points', value: '5' });
    expect(result.setUpdates).toBeNull();
  });

  it('resets progress to 0 on completion', () => {
    const result = processTechCompletion(makeTech(), 200, 0, 100, () => 0);
    expect(result.completed).toBe(true);
    expect(result.progress).toBe(0);
  });

  it('returns accumulated progress on non-completion', () => {
    const result = processTechCompletion(makeTech(), 50, 10, 50, () => 1);
    expect(result.completed).toBe(false);
    expect(result.progress).toBe(55);
  });

  it('completes multiply operation with null updates', () => {
    const result = processTechCompletion(makeTech(), 200, 0, 100, () => 0);
    expect(result.completed).toBe(true);
    expect(result.setUpdates).toBeNull();
    expect(result.appendUpdate).toBeNull();
  });
});
