import { describe, it, expect } from 'vitest';
import { ensureSliderSum, applySliderChange } from '../sliders.js';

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

const CLOSE = { precision: 10 }; // toBeCloseTo decimal places

// ---- ensureSliderSum ----

describe('ensureSliderSum', () => {
  it('does not throw when sum is exactly 100', () => {
    expect(() => ensureSliderSum(sliders(100))).not.toThrow();
    expect(() => ensureSliderSum(sliders(25, 25, 25, 25, 0))).not.toThrow();
  });

  it('does not throw for floating-point sums within tolerance', () => {
    // 100/3 * 3 may not be exactly 100 in floating point
    const third = 100 / 3;
    const s = { industryResources: third, ecoResources: third, defenseResources: third, shipResources: 0, researchResources: 0 };
    expect(() => ensureSliderSum(s)).not.toThrow();
  });

  it('throws when sum is clearly below 100', () => {
    expect(() => ensureSliderSum(sliders(90))).toThrow('100');
  });

  it('throws when sum is clearly above 100', () => {
    expect(() => ensureSliderSum(sliders(100, 10))).toThrow('100');
  });

  it('includes the actual sum in the error message', () => {
    expect(() => ensureSliderSum(sliders(60))).toThrow('60');
  });
});

// ---- applySliderChange: non-focus slider moved (focus absorbs) ----

describe('applySliderChange — non-focus slider moved', () => {
  it('focus slider absorbs the entire change', () => {
    const result = applySliderChange(sliders(100), 'ecoResources', 40, 'industryResources');
    expect(result.ecoResources).toBe(40);
    expect(result.industryResources).toBe(60);
    expect(sum(result)).toBeCloseTo(100, 10);
  });

  it('focus increases when another slider is lowered', () => {
    const result = applySliderChange(sliders(50, 50), 'ecoResources', 20, 'industryResources');
    expect(result.ecoResources).toBe(20);
    expect(result.industryResources).toBe(80);
    expect(sum(result)).toBeCloseTo(100, 10);
  });

  it('non-focus non-changed sliders are untouched', () => {
    const s = sliders(20, 20, 20, 20, 20);
    const result = applySliderChange(s, 'ecoResources', 40, 'industryResources');
    expect(result.ecoResources).toBe(40);
    expect(result.defenseResources).toBe(20);
    expect(result.shipResources).toBe(20);
    expect(result.researchResources).toBe(20);
    expect(result.industryResources).toBe(0);
    expect(sum(result)).toBeCloseTo(100, 10);
  });

  it('clamps newValue so focus does not go below 0', () => {
    const s = { industryResources: 10, ecoResources: 80, defenseResources: 10, shipResources: 0, researchResources: 0 };
    const result = applySliderChange(s, 'defenseResources', 50, 'industryResources');
    expect(result.defenseResources).toBe(20);
    expect(result.industryResources).toBe(0);
    expect(result.ecoResources).toBe(80);
    expect(sum(result)).toBeCloseTo(100, 10);
  });

  it('moving slider to 0 gives all remainder to focus', () => {
    const result = applySliderChange(sliders(50, 50), 'ecoResources', 0, 'industryResources');
    expect(result.industryResources).toBe(100);
    expect(sum(result)).toBeCloseTo(100, 10);
  });

  it('sum is 100 across all non-focus × value combinations', () => {
    const keys = ['shipResources', 'defenseResources', 'ecoResources', 'researchResources'] as const;
    const values = [0, 10, 25, 50, 75, 100];
    const initial = sliders(20, 20, 20, 20, 20);
    for (const key of keys) {
      for (const value of values) {
        const result = applySliderChange(initial, key, value, 'industryResources');
        expect(sum(result), `key=${key} value=${value}`).toBeCloseTo(100, 10);
      }
    }
  });

  it('does not mutate the original sliders object', () => {
    const original = sliders(50, 50);
    applySliderChange(original, 'ecoResources', 10, 'industryResources');
    expect(original.ecoResources).toBe(50);
    expect(original.industryResources).toBe(50);
  });
});

// ---- applySliderChange: focus slider moved (equal delta to others) ----

describe('applySliderChange — focus slider moved', () => {
  it('raises focus, applies equal delta to others', () => {
    // industry=0 (focus), eco=20, ship=30, defense=30, research=20. Move industry to 40.
    // diff=-40, delta=-10 each.
    const s = { industryResources: 0, ecoResources: 20, shipResources: 30, defenseResources: 30, researchResources: 20 };
    const result = applySliderChange(s, 'industryResources', 40, 'industryResources');
    expect(result.industryResources).toBe(40);
    expect(result.ecoResources).toBeCloseTo(10, CLOSE.precision);
    expect(result.shipResources).toBeCloseTo(20, CLOSE.precision);
    expect(result.defenseResources).toBeCloseTo(20, CLOSE.precision);
    expect(result.researchResources).toBeCloseTo(10, CLOSE.precision);
    expect(sum(result)).toBeCloseTo(100, CLOSE.precision);
  });

  it('lowers focus, applies equal delta to others', () => {
    // industry=60 (focus), eco=10, ship=10, defense=10, research=10. Move industry to 20.
    // diff=+40, delta=+10 each.
    const s = { industryResources: 60, ecoResources: 10, shipResources: 10, defenseResources: 10, researchResources: 10 };
    const result = applySliderChange(s, 'industryResources', 20, 'industryResources');
    expect(result.industryResources).toBe(20);
    expect(result.ecoResources).toBeCloseTo(20, CLOSE.precision);
    expect(result.shipResources).toBeCloseTo(20, CLOSE.precision);
    expect(result.defenseResources).toBeCloseTo(20, CLOSE.precision);
    expect(result.researchResources).toBeCloseTo(20, CLOSE.precision);
    expect(sum(result)).toBeCloseTo(100, CLOSE.precision);
  });

  it('no rounding artefacts when moving focus in small increments', () => {
    // Repeatedly raise industry by 1 from 50; sum must stay at 100.
    let s = sliders(50, 12.5, 12.5, 12.5, 12.5);
    for (let v = 51; v <= 70; v++) {
      s = applySliderChange(s, 'industryResources', v, 'industryResources');
      expect(sum(s), `industry=${v}`).toBeCloseTo(100, 10);
    }
  });

  it('clamps sliders to 0 and returns deficit to focus', () => {
    // industry=0 (focus), eco=5, ship=5, defense=0, research=0. Move industry to 96.
    // diff=-6, delta=-1.5 each. ship:5-1.5=3.5, defense:0-1.5→0 deficit=1.5,
    // eco:5-1.5=3.5, research:0-1.5→0 deficit=3. focus=96-3=93.
    const s = { industryResources: 0, ecoResources: 5, shipResources: 5, defenseResources: 0, researchResources: 0 };
    const result = applySliderChange(s, 'industryResources', 96, 'industryResources');
    expect(result.industryResources).toBeCloseTo(93, CLOSE.precision);
    expect(result.shipResources).toBeCloseTo(3.5, CLOSE.precision);
    expect(result.defenseResources).toBe(0);
    expect(result.ecoResources).toBeCloseTo(3.5, CLOSE.precision);
    expect(result.researchResources).toBe(0);
    expect(sum(result)).toBeCloseTo(100, CLOSE.precision);
  });

  it('when all others are 0, focus is clamped to current sum (cannot rise further)', () => {
    const result = applySliderChange(sliders(100), 'industryResources', 100, 'industryResources');
    expect(result.industryResources).toBe(100);
    expect(sum(result)).toBeCloseTo(100, CLOSE.precision);
  });

  it('ecology is treated the same as any other slider', () => {
    // industry=0 (focus), eco=40, ship=0, defense=0, research=60. Move industry to 40.
    // diff=-40, delta=-10. ship:0-10→0 deficit=10, defense:0-10→0 deficit=20, eco:40-10=30, research:60-10=50.
    // focus=40-20=20.
    const s = { industryResources: 0, ecoResources: 40, shipResources: 0, defenseResources: 0, researchResources: 60 };
    const result = applySliderChange(s, 'industryResources', 40, 'industryResources');
    expect(result.industryResources).toBeCloseTo(20, CLOSE.precision);
    expect(result.ecoResources).toBeCloseTo(30, CLOSE.precision);
    expect(result.shipResources).toBe(0);
    expect(result.defenseResources).toBe(0);
    expect(result.researchResources).toBeCloseTo(50, CLOSE.precision);
    expect(sum(result)).toBeCloseTo(100, CLOSE.precision);
  });

  it('sum is 100 across all focus × value combinations', () => {
    const keys = ['shipResources', 'defenseResources', 'industryResources', 'ecoResources', 'researchResources'] as const;
    const values = [0, 10, 25, 50, 75, 100];
    const initial = sliders(20, 20, 20, 20, 20);
    for (const focus of keys) {
      for (const value of values) {
        const result = applySliderChange(initial, focus, value, focus);
        expect(sum(result), `focus=${focus} value=${value}`).toBeCloseTo(100, 10);
      }
    }
  });
});
