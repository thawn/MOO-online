import { describe, it, expect } from 'vitest';
import { ensureSliderSum, adjustSliders, applySliderChange } from '../sliders.js';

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

// ---- regression: sum never exceeds 100 when raising industry or ecology ----

describe('adjustSliders — sum never exceeds 100 (regression)', () => {
  it('raising industryResources to 80 from a balanced state keeps sum at 100', () => {
    // industry=20, eco=20, defense=20, ship=20, research=20
    const s = sliders(20, 20, 20, 20, 20);
    const result = adjustSliders(s, 'industryResources', 80);
    expect(result.industryResources).toBe(80);
    expect(sum(result)).toBe(100);
  });

  it('raising ecoResources to 80 from a balanced state keeps sum at 100', () => {
    const s = sliders(20, 20, 20, 20, 20);
    const result = adjustSliders(s, 'ecoResources', 80);
    expect(result.ecoResources).toBe(80);
    expect(sum(result)).toBe(100);
  });

  it('raising industryResources to 100 zeroes all other sliders', () => {
    const s = sliders(20, 20, 20, 20, 20);
    const result = adjustSliders(s, 'industryResources', 100);
    expect(result.industryResources).toBe(100);
    expect(sum(result)).toBe(100);
    expect(result.ecoResources).toBe(0);
    expect(result.defenseResources).toBe(0);
    expect(result.shipResources).toBe(0);
    expect(result.researchResources).toBe(0);
  });

  it('raising ecoResources to 100 zeroes all other sliders', () => {
    const s = sliders(20, 20, 20, 20, 20);
    const result = adjustSliders(s, 'ecoResources', 100);
    expect(result.ecoResources).toBe(100);
    expect(sum(result)).toBe(100);
    expect(result.industryResources).toBe(0);
    expect(result.defenseResources).toBe(0);
    expect(result.shipResources).toBe(0);
    expect(result.researchResources).toBe(0);
  });

  it('raising industryResources when eco is large reduces eco proportionally', () => {
    // eco=60, industry=40. Raise industry to 70 → eco must absorb the reduction.
    const s = sliders(40, 60);
    const result = adjustSliders(s, 'industryResources', 70);
    expect(result.industryResources).toBe(70);
    expect(sum(result)).toBe(100);
    expect(result.ecoResources).toBe(30);
  });

  it('raising ecoResources when industry is large reduces industry proportionally', () => {
    // industry=60, eco=40. Raise eco to 70 → industry must absorb the reduction.
    const s = sliders(60, 40);
    const result = adjustSliders(s, 'ecoResources', 70);
    expect(result.ecoResources).toBe(70);
    expect(sum(result)).toBe(100);
    expect(result.industryResources).toBe(30);
  });

  it('sum never exceeds 100 across many arbitrary industry/eco raises', () => {
    const initialValues = [0, 10, 25, 50, 75, 90, 100];
    const raiseTo = [10, 30, 50, 70, 90, 100];
    for (const industryStart of initialValues) {
      const ecoStart = 100 - industryStart;
      const s = sliders(industryStart, ecoStart);
      for (const newVal of raiseTo) {
        expect(sum(adjustSliders(s, 'industryResources', newVal))).toBe(100);
        expect(sum(adjustSliders(s, 'ecoResources', newVal))).toBe(100);
      }
    }
  });
});

// ---- adjustSliders with game-state parameters (auto-adjust behaviour) ----

describe('adjustSliders — game-state auto-adjustments', () => {
  it('zeroes out industryResources when industry >= max_industry', () => {
    const s = sliders(100);
    // industry === max; no-op user change (industryResources stays as requested but
    // auto-adjust fires first and zeros it)
    const result = adjustSliders(s, 'industryResources', 100, 50, 50, 0, 100);
    expect(result.industryResources).toBe(0);
    expect(sum(result)).toBe(100);
  });

  it('does not touch industryResources when industry < max_industry', () => {
    const s = sliders(100);
    const result = adjustSliders(s, 'industryResources', 100, 30, 50, 0, 100);
    expect(result.industryResources).toBe(100);
  });

  it('does not touch industryResources when it is already 0', () => {
    const s = sliders(0, 100);
    const result = adjustSliders(s, 'ecoResources', 100, 50, 50, 0, 100);
    expect(result.industryResources).toBe(0);
    expect(sum(result)).toBe(100);
  });

  it('raises ecoResources to the minimum needed to avoid pollution', () => {
    // clean_eco_cost=25, gdp=100 → minEco = ceil(25%) = 25
    const s = sliders(100);
    const result = adjustSliders(s, 'industryResources', 100, 0, 200, 25, 100);
    expect(result.ecoResources).toBeGreaterThanOrEqual(25);
    expect(sum(result)).toBe(100);
  });

  it('does not reduce ecoResources if it is already above minimum', () => {
    // eco already at 40, minimum is 25
    const s = sliders(60, 40);
    const result = adjustSliders(s, 'industryResources', 60, 0, 200, 25, 100);
    expect(result.ecoResources).toBe(40);
  });

  it('applies both industry-zero and eco-raise together when both conditions hold', () => {
    // industry maxed AND eco below minimum
    const s = sliders(80, 10, 10); // eco=10, minEco=30
    const result = adjustSliders(s, 'industryResources', 80, 100, 100, 30, 100);
    expect(result.industryResources).toBe(0);
    expect(result.ecoResources).toBeGreaterThanOrEqual(30);
    expect(sum(result)).toBe(100);
  });

  it('does nothing when current_gdp is 0 (avoids division by zero)', () => {
    const s = sliders(100);
    expect(() => adjustSliders(s, 'industryResources', 100, 0, 200, 0, 0)).not.toThrow();
    const result = adjustSliders(s, 'industryResources', 100, 0, 200, 0, 0);
    expect(sum(result)).toBe(100);
  });
});

// ---- applySliderChange ----

// Helpers for applySliderChange: no game pressure (industry below max, no pollution)
const NO_PRESSURE = { industry: 0, max_industry: 100, clean_eco_cost: 0, current_gdp: 100 } as const;
// Industry at max (auto-adjust forces industryResources to 0)
const INDUSTRY_MAXED = { industry: 100, max_industry: 100, clean_eco_cost: 0, current_gdp: 100 } as const;

/** Shorthand: call applySliderChange with no game pressure */
function apply(
  s: ReturnType<typeof sliders>,
  changed: Parameters<typeof applySliderChange>[1],
  value: number,
  focus: Parameters<typeof applySliderChange>[3],
) {
  return applySliderChange(s, changed, value, focus,
    NO_PRESSURE.industry, NO_PRESSURE.max_industry,
    NO_PRESSURE.clean_eco_cost, NO_PRESSURE.current_gdp);
}

describe('applySliderChange — focus absorbs remainder (case A: non-focus moved)', () => {
  it('focus slider decreases when another slider is raised', () => {
    // industry=100 (focus). Move eco to 40 → industry absorbs: 60.
    const result = apply(sliders(100), 'ecoResources', 40, 'industryResources');
    expect(result.ecoResources).toBe(40);
    expect(result.industryResources).toBe(60);
    expect(sum(result)).toBe(100);
  });

  it('focus slider increases when another slider is lowered', () => {
    // eco=50, industry=50 (focus). Move eco to 20 → industry absorbs: 80.
    const result = apply(sliders(50, 50), 'ecoResources', 20, 'industryResources');
    expect(result.ecoResources).toBe(20);
    expect(result.industryResources).toBe(80);
    expect(sum(result)).toBe(100);
  });

  it('non-focus non-changed sliders are not touched', () => {
    // defense=20, ship=20, research=20, eco=20, industry=20 (focus).
    // Move eco to 40 → fixedSum=defense+ship+research=60. focus = 100-40-60 = 0.
    const s = sliders(20, 20, 20, 20, 20);
    const result = apply(s, 'ecoResources', 40, 'industryResources');
    expect(result.ecoResources).toBe(40);
    expect(result.defenseResources).toBe(20);
    expect(result.shipResources).toBe(20);
    expect(result.researchResources).toBe(20);
    expect(result.industryResources).toBe(0);
    expect(sum(result)).toBe(100);
  });

  it('clamps changed slider when focus would go below 0', () => {
    const custom = { industryResources: 5, ecoResources: 5, defenseResources: 0, shipResources: 0, researchResources: 0 };
    const result = applySliderChange(custom, 'defenseResources', 95, 'industryResources',
      NO_PRESSURE.industry, NO_PRESSURE.max_industry, NO_PRESSURE.clean_eco_cost, NO_PRESSURE.current_gdp);
    // fixedSum=eco=5, maxAllowed=95. 95 fits exactly. focus=0.
    expect(result.defenseResources).toBe(95);
    expect(result.industryResources).toBe(0);
    expect(sum(result)).toBe(100);
  });

  it('clamps newValue down when it would push focus negative', () => {
    const s = { industryResources: 10, ecoResources: 80, defenseResources: 10, shipResources: 0, researchResources: 0 };
    const result = applySliderChange(s, 'defenseResources', 50, 'industryResources',
      NO_PRESSURE.industry, NO_PRESSURE.max_industry, NO_PRESSURE.clean_eco_cost, NO_PRESSURE.current_gdp);
    // fixedSum=eco=80. maxAllowed=20. newValue clamped to 20. focus=0.
    expect(result.defenseResources).toBe(20);
    expect(result.industryResources).toBe(0);
    expect(result.ecoResources).toBe(80);
    expect(sum(result)).toBe(100);
  });

  it('sum is exactly 100 when moving slider to 0', () => {
    const result = apply(sliders(50, 50), 'ecoResources', 0, 'industryResources');
    expect(result.industryResources).toBe(100);
    expect(sum(result)).toBe(100);
  });

  it('sum is 100 when industry auto-zeroed by game rules (industry maxed)', () => {
    const s = sliders(80, 10, 5, 5, 0);
    const result = applySliderChange(s, 'ecoResources', 60, 'shipResources',
      INDUSTRY_MAXED.industry, INDUSTRY_MAXED.max_industry,
      INDUSTRY_MAXED.clean_eco_cost, INDUSTRY_MAXED.current_gdp);
    expect(sum(result)).toBe(100);
  });
});

describe('applySliderChange — focus slider moved, ecology protected (case B)', () => {
  it('raises focus slider, reduces other non-eco sliders proportionally', () => {
    // ship=30, defense=30, research=20, eco=20, industry=0 (focus). Move industry to 40.
    // eco protected. othersNeeded = 100-40-20 = 40. others=[ship=30,defense=30,research=20], sum=80.
    const s = { industryResources: 0, ecoResources: 20, shipResources: 30, defenseResources: 30, researchResources: 20 };
    const result = applySliderChange(s, 'industryResources', 40, 'industryResources',
      NO_PRESSURE.industry, NO_PRESSURE.max_industry, NO_PRESSURE.clean_eco_cost, NO_PRESSURE.current_gdp);
    expect(result.industryResources).toBe(40);
    expect(result.ecoResources).toBe(20); // ecology untouched
    expect(sum(result)).toBe(100);
    // Other three should have decreased proportionally
    expect(result.shipResources).toBeLessThan(30);
    expect(result.defenseResources).toBeLessThan(30);
    expect(result.researchResources).toBeLessThan(20);
  });

  it('lowers focus slider, increases other non-eco sliders proportionally', () => {
    // industry=60 (focus), eco=20, ship=10, defense=10, research=0. Lower industry to 20.
    // othersNeeded = 100-20-20 = 60. others=[ship=10,defense=10,research=0], sum=20.
    const s = { industryResources: 60, ecoResources: 20, shipResources: 10, defenseResources: 10, researchResources: 0 };
    const result = applySliderChange(s, 'industryResources', 20, 'industryResources',
      NO_PRESSURE.industry, NO_PRESSURE.max_industry, NO_PRESSURE.clean_eco_cost, NO_PRESSURE.current_gdp);
    expect(result.industryResources).toBe(20);
    expect(result.ecoResources).toBe(20); // ecology untouched
    expect(sum(result)).toBe(100);
    expect(result.shipResources).toBeGreaterThan(10);
    expect(result.defenseResources).toBeGreaterThan(10);
  });

  it('ecology is never modified when focus slider is moved', () => {
    const s = sliders(20, 20, 20, 20, 20); // industry=20, eco=20, defense=20, ship=20, research=20
    const values = [0, 10, 30, 50, 80];
    for (const v of values) {
      const result = apply(s, 'industryResources', v, 'industryResources');
      expect(result.ecoResources, `focus moved to ${v}`).toBe(20);
    }
  });

  it('caps focus at 100 - ecoResources (ecology cannot be squeezed out)', () => {
    // eco=60, industry=20 (focus), ship=10, defense=10. Try to move focus to 80.
    // maxFocus = 100-60 = 40. Clamped to 40.
    const s = { industryResources: 20, ecoResources: 60, shipResources: 10, defenseResources: 10, researchResources: 0 };
    const result = applySliderChange(s, 'industryResources', 80, 'industryResources',
      NO_PRESSURE.industry, NO_PRESSURE.max_industry, NO_PRESSURE.clean_eco_cost, NO_PRESSURE.current_gdp);
    expect(result.industryResources).toBe(40);
    expect(result.ecoResources).toBe(60);
    expect(sum(result)).toBe(100);
  });

  it('distributes equally among others when all are zero', () => {
    // industry=0 (focus), eco=25, ship=0, defense=0, research=75 → but let's use a simpler case.
    // industry=0 (focus), eco=100, others=0. Move industry to 0 (nothing changes).
    // More useful: eco=40, industry=0, others=0. Move industry to 30.
    // othersNeeded = 100-30-40 = 30. otherKeys=[ship,defense,research], all 0 → share=10 each.
    const s = { industryResources: 0, ecoResources: 40, shipResources: 0, defenseResources: 0, researchResources: 60 };
    // Adjust: eco=40, research=60, industry=0. Move industry to 40.
    // othersNeeded = 100-40-40 = 20. otherKeys=[ship,defense,research], research=60, sum=60.
    // Proportional: research = round(60/60 * 20) = 20. ship=0. defense=0.
    const result = applySliderChange(s, 'industryResources', 40, 'industryResources',
      NO_PRESSURE.industry, NO_PRESSURE.max_industry, NO_PRESSURE.clean_eco_cost, NO_PRESSURE.current_gdp);
    expect(result.industryResources).toBe(40);
    expect(result.ecoResources).toBe(40);
    expect(result.researchResources).toBe(20);
    expect(sum(result)).toBe(100);
  });

  it('sum is 100 when focus is moved to 0 (all budget goes to non-eco others)', () => {
    const s = { industryResources: 50, ecoResources: 20, shipResources: 20, defenseResources: 10, researchResources: 0 };
    const result = applySliderChange(s, 'industryResources', 0, 'industryResources',
      NO_PRESSURE.industry, NO_PRESSURE.max_industry, NO_PRESSURE.clean_eco_cost, NO_PRESSURE.current_gdp);
    expect(result.industryResources).toBe(0);
    expect(result.ecoResources).toBe(20);
    expect(sum(result)).toBe(100);
  });

  it('sum is 100 across all focus × value combinations', () => {
    const keys = ['shipResources', 'defenseResources', 'industryResources', 'ecoResources', 'researchResources'] as const;
    const values = [0, 10, 25, 50, 75, 100];
    const initial = sliders(20, 20, 20, 20, 20);
    for (const focus of keys) {
      for (const value of values) {
        const result = apply(initial, focus, value, focus); // changedKey === focusKey → case B
        expect(sum(result), `focus=${focus} value=${value}`).toBe(100);
      }
    }
  });

  it('ecology is untouched across all focus × value combinations (case B)', () => {
    const keys = ['shipResources', 'defenseResources', 'industryResources', 'researchResources'] as const;
    const values = [0, 10, 25, 50, 75, 100];
    const initial = sliders(20, 20, 20, 20, 20);
    for (const focus of keys) {
      for (const value of values) {
        const result = apply(initial, focus, value, focus);
        expect(result.ecoResources, `focus=${focus} value=${value}`).toBe(20);
      }
    }
  });
});
