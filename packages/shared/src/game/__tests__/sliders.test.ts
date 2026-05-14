import { describe, it, expect } from 'vitest';
import { ensureSliderSum, adjustSliders, autoAdjustSliders } from '../sliders.js';

// ---- helpers ----

function sliders(
  industry = 100,
  eco = 0,
  defense = 0,
  ship = 0,
  research = 0,
) {
  return {
    industryResources: industry,
    ecoResources: eco,
    defenseResources: defense,
    shipResources: ship,
    researchResources: research,
  };
}

function sum(s: ReturnType<typeof sliders>): number {
  return (
    s.industryResources +
    s.ecoResources +
    s.defenseResources +
    s.shipResources +
    s.researchResources
  );
}

// ---- ensureSliderSum ----

describe('ensureSliderSum', () => {
  it('does not throw when sum is exactly 100', () => {
    expect(() => ensureSliderSum(sliders(100))).not.toThrow();
    expect(() => ensureSliderSum(sliders(25, 25, 25, 25, 0))).not.toThrow();
  });

  it('throws when sum is below 100', () => {
    expect(() => ensureSliderSum(sliders(90))).toThrow('100');
  });

  it('throws when sum is above 100', () => {
    expect(() => ensureSliderSum(sliders(100, 10))).toThrow('100');
  });

  it('includes the actual sum in the error message', () => {
    expect(() => ensureSliderSum(sliders(60))).toThrow('60');
  });
});

// ---- adjustSliders ----

describe('adjustSliders', () => {
  it('always produces a result that sums to 100', () => {
    const cases = [
      { initial: sliders(100), key: 'ecoResources' as const, value: 30 },
      { initial: sliders(50, 50), key: 'researchResources' as const, value: 20 },
      { initial: sliders(25, 25, 25, 25), key: 'industryResources' as const, value: 0 },
      { initial: sliders(100), key: 'industryResources' as const, value: 100 },
    ];
    for (const { initial, key, value } of cases) {
      const result = adjustSliders(initial, key, value);
      expect(sum(result)).toBe(100);
    }
  });

  it('sets the changed key to the requested value', () => {
    const result = adjustSliders(sliders(100), 'ecoResources', 30);
    expect(result.ecoResources).toBe(30);
  });

  it('distributes remainder proportionally when others are non-zero', () => {
    // Start: industry=50, eco=50. Change eco to 20 → remainder=80 for industry alone
    const result = adjustSliders(sliders(50, 50), 'ecoResources', 20);
    expect(result.ecoResources).toBe(20);
    expect(result.industryResources).toBe(80);
    expect(sum(result)).toBe(100);
  });

  it('distributes remainder equally when all others are zero', () => {
    // Start: industry=100 (others all 0). Change industry to 0.
    const result = adjustSliders(sliders(100), 'industryResources', 0);
    // 100 distributed across 4 other sliders: 25 each
    expect(sum(result)).toBe(100);
    expect(result.industryResources).toBe(0);
    // Each of the 4 others should be 25
    expect(result.ecoResources).toBe(25);
    expect(result.defenseResources).toBe(25);
    expect(result.shipResources).toBe(25);
    expect(result.researchResources).toBe(25);
  });

  it('keeps unchanged keys at zero when setting changed key to 100', () => {
    const result = adjustSliders(sliders(50, 50), 'industryResources', 100);
    expect(result.industryResources).toBe(100);
    expect(result.ecoResources).toBe(0);
    expect(sum(result)).toBe(100);
  });

  it('does not mutate the original sliders object', () => {
    const original = sliders(50, 50);
    adjustSliders(original, 'ecoResources', 10);
    expect(original.ecoResources).toBe(50);
    expect(original.industryResources).toBe(50);
  });

  it('handles multi-way proportional distribution correctly', () => {
    // industry=40, eco=30, defense=30. Change defense to 0.
    const s = { industryResources: 40, ecoResources: 30, defenseResources: 30, shipResources: 0, researchResources: 0 };
    const result = adjustSliders(s, 'defenseResources', 0);
    expect(result.defenseResources).toBe(0);
    expect(sum(result)).toBe(100);
    // industry and eco should share the 100 proportionally (40:30 → ~57:43)
    expect(result.industryResources + result.ecoResources).toBe(100);
  });
});

// ---- autoAdjustSliders ----

describe('autoAdjustSliders', () => {
  it('zeroes out industryResources when industry >= max_industry', () => {
    const s = sliders(100);
    const result = autoAdjustSliders(s, 50, 50, 0, 100); // industry === max
    expect(result.industryResources).toBe(0);
    expect(sum(result)).toBe(100);
  });

  it('does not touch industryResources when industry < max_industry', () => {
    const s = sliders(100);
    const result = autoAdjustSliders(s, 30, 50, 0, 100);
    expect(result.industryResources).toBe(100);
  });

  it('does not touch industryResources when it is already 0', () => {
    const s = sliders(0, 100);
    const result = autoAdjustSliders(s, 50, 50, 0, 100);
    expect(result.industryResources).toBe(0);
    expect(sum(result)).toBe(100);
  });

  it('raises ecoResources to the minimum needed to avoid pollution', () => {
    // clean_eco_cost=25, gdp=100 → minEco = ceil(25%) = 25
    const s = sliders(100);
    const result = autoAdjustSliders(s, 0, 200, 25, 100);
    expect(result.ecoResources).toBeGreaterThanOrEqual(25);
    expect(sum(result)).toBe(100);
  });

  it('does not reduce ecoResources if it is already above minimum', () => {
    // eco already at 40, minimum is 25
    const s = sliders(60, 40);
    const result = autoAdjustSliders(s, 0, 200, 25, 100);
    expect(result.ecoResources).toBe(40);
  });

  it('applies both industry-zero and eco-raise together when both conditions hold', () => {
    // industry maxed AND eco below minimum
    const s = sliders(80, 10, 10); // eco=10, minEco=30
    const result = autoAdjustSliders(s, 100, 100, 30, 100);
    expect(result.industryResources).toBe(0);
    expect(result.ecoResources).toBeGreaterThanOrEqual(30);
    expect(sum(result)).toBe(100);
  });

  it('does nothing when current_gdp is 0 (avoids division by zero)', () => {
    const s = sliders(100);
    expect(() => autoAdjustSliders(s, 0, 200, 0, 0)).not.toThrow();
    const result = autoAdjustSliders(s, 0, 200, 0, 0);
    expect(sum(result)).toBe(100);
  });
});
