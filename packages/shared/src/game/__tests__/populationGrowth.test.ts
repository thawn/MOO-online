import { describe, it, expect } from 'vitest';
import { calculatePopulationGrowth } from '../populationGrowth.js';

const GROWTH = 0.07; // Human pop_growth rate

describe('calculatePopulationGrowth', () => {
  describe('low population (< 80% of max) — exponential growth', () => {
    it('grows by pop * growth when well below 80% of max', () => {
      const pop = 2;
      const max = 10;
      // new_pop = 2 + 2*0.07 = 2.14, which is < 8 (80% of 10) → exponential branch
      const result = calculatePopulationGrowth(pop, GROWTH, max);
      expect(result).toBeCloseTo(2.14, 5);
    });

    it('never goes below 0.1 (minimum floor)', () => {
      const result = calculatePopulationGrowth(0.001, GROWTH, 10);
      expect(result).toBe(0.1);
    });

    it('handles a starting pop of exactly 0.1', () => {
      const result = calculatePopulationGrowth(0.1, GROWTH, 10);
      expect(result).toBeGreaterThan(0.1);
    });
  });

  describe('near max population (>= 80% of max) — logistic slowdown', () => {
    it('slows down as pop approaches max', () => {
      const pop = 8.5; // 85% of 10
      const max = 10;
      const exponentialGrowth = pop * GROWTH; // what pure exponential would give
      const result = calculatePopulationGrowth(pop, GROWTH, max);
      const logisticGrowth = result - pop;
      // Logistic branch adds less than exponential would
      expect(logisticGrowth).toBeLessThan(exponentialGrowth);
      expect(result).toBeGreaterThan(pop); // still growing
    });

    it('is capped at max_pop', () => {
      const pop = 9.99;
      const max = 10;
      const result = calculatePopulationGrowth(pop, GROWTH, max);
      expect(result).toBeLessThanOrEqual(max);
    });

    it('reaches exactly max_pop when growth pushes it over', () => {
      // A pop very close to max that would overshoot — must be clamped
      const pop = 9.95;
      const max = 10;
      const result = calculatePopulationGrowth(pop, GROWTH, max);
      expect(result).toBe(max);
    });
  });

  describe('population at max — no change', () => {
    it('returns max_pop unchanged when pop === max', () => {
      const result = calculatePopulationGrowth(10, GROWTH, 10);
      expect(result).toBe(10);
    });
  });

  describe('population above max — decline', () => {
    it('declines when pop > max_pop', () => {
      const pop = 12;
      const max = 10;
      const result = calculatePopulationGrowth(pop, GROWTH, max);
      expect(result).toBeLessThan(pop);
    });

    it('declines by 0.05 + (excess / 2)', () => {
      const pop = 12;
      const max = 10;
      // expected: 12 - (0.05 + (12-10)/2) = 12 - 1.05 = 10.95
      // then clamped to max(10) because result < max? No: 10.95 > 10, no clamp.
      const result = calculatePopulationGrowth(pop, GROWTH, max);
      expect(result).toBeCloseTo(10.95, 5);
    });

    it('clamps to max_pop if decline overshoots below max', () => {
      // pop just barely above max — decline could go below max
      const pop = 10.01;
      const max = 10;
      // decline = 0.05 + 0.01/2 = 0.055 → result = 9.955 < max → clamped to 10
      const result = calculatePopulationGrowth(pop, GROWTH, max);
      expect(result).toBe(max);
    });

    it('does not go below 0.1 even during decline', () => {
      // Extremely hostile: pop way below max due to previous pollution, but overshooting
      const result = calculatePopulationGrowth(0.05, GROWTH, 0.0001);
      expect(result).toBe(0.1);
    });
  });

  describe('growth rate sensitivity', () => {
    it('higher growth rate produces faster growth', () => {
      const low = calculatePopulationGrowth(2, 0.03, 10);
      const high = calculatePopulationGrowth(2, 0.15, 10);
      expect(high).toBeGreaterThan(low);
    });

    it('growth rate of 0 keeps pop unchanged (below 80% threshold)', () => {
      const result = calculatePopulationGrowth(2, 0, 10);
      expect(result).toBe(2);
    });
  });
});
