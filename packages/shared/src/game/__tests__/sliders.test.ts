import { describe, it, expect } from 'vitest';
import {
  ensureSliderSum,
  applySliderChange,
  parseLockedSliders,
  serializeLockedSliders,
  transferFocus,
  SLIDER_KEYS,
} from '../sliders.js';
import type { SliderKey } from '../sliders.js';

// ---- helpers ----

function sliders(industry = 100, eco = 0, defense = 0, ship = 0, research = 0) {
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
    const s = {
      industryResources: third,
      ecoResources: third,
      defenseResources: third,
      shipResources: 0,
      researchResources: 0,
    };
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
    const s = {
      industryResources: 10,
      ecoResources: 80,
      defenseResources: 10,
      shipResources: 0,
      researchResources: 0,
    };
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
    const keys = [
      'shipResources',
      'defenseResources',
      'ecoResources',
      'researchResources',
    ] as const;
    const values = [0, 10, 25, 50, 75, 100];
    const initial = sliders(20, 20, 20, 20, 20);
    for (const key of keys) {
      for (const value of values) {
        const result = applySliderChange(initial, key, value, 'industryResources');
        expect(sum(result), `key=${key} value=${value}`).toBeCloseTo(100, 10);
      }
    }
  });

  it('normalizes floating-point noise at slider bounds', () => {
    const s = {
      industryResources: 0,
      ecoResources: 99.23809523809524,
      shipResources: 1 / 3,
      defenseResources: 3 / 7,
      researchResources: 0,
    };
    const result = applySliderChange(s, 'ecoResources', 99.23809523809524, 'industryResources');
    expect(result.industryResources).toBe(0);
    for (const value of Object.values(result)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(100);
    }
    expect(sum(result)).toBeCloseTo(100, 10);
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
    const s = {
      industryResources: 0,
      ecoResources: 20,
      shipResources: 30,
      defenseResources: 30,
      researchResources: 20,
    };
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
    const s = {
      industryResources: 60,
      ecoResources: 10,
      shipResources: 10,
      defenseResources: 10,
      researchResources: 10,
    };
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
    const s = {
      industryResources: 0,
      ecoResources: 5,
      shipResources: 5,
      defenseResources: 0,
      researchResources: 0,
    };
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
    const s = {
      industryResources: 0,
      ecoResources: 40,
      shipResources: 0,
      defenseResources: 0,
      researchResources: 60,
    };
    const result = applySliderChange(s, 'industryResources', 40, 'industryResources');
    expect(result.industryResources).toBeCloseTo(20, CLOSE.precision);
    expect(result.ecoResources).toBeCloseTo(30, CLOSE.precision);
    expect(result.shipResources).toBe(0);
    expect(result.defenseResources).toBe(0);
    expect(result.researchResources).toBeCloseTo(50, CLOSE.precision);
    expect(sum(result)).toBeCloseTo(100, CLOSE.precision);
  });

  it('sum is 100 across all focus × value combinations', () => {
    const keys = [
      'shipResources',
      'defenseResources',
      'industryResources',
      'ecoResources',
      'researchResources',
    ] as const;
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

// ---- parseLockedSliders ----

describe('parseLockedSliders', () => {
  it('returns an empty set for an empty string', () => {
    expect(parseLockedSliders('').size).toBe(0);
  });

  it('parses a single valid key', () => {
    const result = parseLockedSliders('shipResources');
    expect(result.has('shipResources')).toBe(true);
    expect(result.size).toBe(1);
  });

  it('parses multiple valid keys', () => {
    const result = parseLockedSliders('shipResources,ecoResources');
    expect(result.has('shipResources')).toBe(true);
    expect(result.has('ecoResources')).toBe(true);
    expect(result.size).toBe(2);
  });

  it('silently drops invalid/unknown keys', () => {
    const result = parseLockedSliders('shipResources,GARBAGE,ecoResources,focus');
    expect(result.has('shipResources')).toBe(true);
    expect(result.has('ecoResources')).toBe(true);
    expect(result.size).toBe(2);
  });

  it('handles whitespace around tokens', () => {
    const result = parseLockedSliders(' shipResources , ecoResources ');
    expect(result.has('shipResources')).toBe(true);
    expect(result.has('ecoResources')).toBe(true);
  });

  it('accepts all five slider keys', () => {
    const all = SLIDER_KEYS.join(',');
    const result = parseLockedSliders(all);
    expect(result.size).toBe(5);
  });
});

// ---- serializeLockedSliders ----

describe('serializeLockedSliders', () => {
  it('returns an empty string for an empty set', () => {
    expect(serializeLockedSliders(new Set())).toBe('');
  });

  it('round-trips through parseLockedSliders', () => {
    const original = new Set<SliderKey>(['shipResources', 'ecoResources']);
    const serialized = serializeLockedSliders(original);
    const parsed = parseLockedSliders(serialized);
    expect(parsed).toEqual(original);
  });

  it('single key serializes without commas', () => {
    const result = serializeLockedSliders(new Set<SliderKey>(['researchResources']));
    expect(result).toBe('researchResources');
  });
});

// ---- applySliderChange — locked sliders ----

describe('applySliderChange — locked sliders', () => {
  it('moving a locked non-focus slider still changes its value; focus absorbs', () => {
    // ship is locked but user explicitly drags it — should behave the same as unlocked non-focus
    const s = sliders(60, 20, 10, 10, 0);
    const locked = new Set<SliderKey>(['shipResources']);
    const result = applySliderChange(s, 'shipResources', 30, 'industryResources', locked);
    expect(result.shipResources).toBe(30);
    expect(result.ecoResources).toBe(20); // untouched
    expect(result.defenseResources).toBe(10); // untouched
    expect(result.researchResources).toBe(0); // untouched
    expect(result.industryResources).toBe(40); // absorbed delta
    expect(sum(result)).toBeCloseTo(100, 10);
  });

  it('moving focus with one locked slider leaves that slider frozen', () => {
    // industry=50(focus), eco=20, ship=10(locked), defense=10, research=10
    // raise industry to 70: delta=-20 split over eco,defense,research (not ship)
    // each gets -20/3 ≈ -6.667 → eco≈13.333, defense≈3.333, research≈3.333
    const s = {
      industryResources: 50,
      ecoResources: 20,
      shipResources: 10,
      defenseResources: 10,
      researchResources: 10,
    };
    const locked = new Set<SliderKey>(['shipResources']);
    const result = applySliderChange(s, 'industryResources', 70, 'industryResources', locked);
    expect(result.industryResources).toBe(70);
    expect(result.shipResources).toBe(10); // frozen
    expect(result.ecoResources).toBeCloseTo(20 - 20 / 3, 10);
    expect(result.defenseResources).toBeCloseTo(10 - 20 / 3, 10);
    expect(result.researchResources).toBeCloseTo(10 - 20 / 3, 10);
    expect(sum(result)).toBeCloseTo(100, 10);
  });

  it('moving focus with multiple locked sliders distributes delta only among unlocked others', () => {
    // industry=20(focus), eco=20, ship=30(locked), defense=20(locked), research=10
    // lower industry to 10: remainder goes up by 10, split between eco and research only
    const s = {
      industryResources: 20,
      ecoResources: 20,
      shipResources: 30,
      defenseResources: 20,
      researchResources: 10,
    };
    const locked = new Set<SliderKey>(['shipResources', 'defenseResources']);
    const result = applySliderChange(s, 'industryResources', 10, 'industryResources', locked);
    expect(result.industryResources).toBe(10);
    expect(result.shipResources).toBe(30); // frozen
    expect(result.defenseResources).toBe(20); // frozen
    expect(result.ecoResources).toBeCloseTo(25, 10); // +5
    expect(result.researchResources).toBeCloseTo(15, 10); // +5
    expect(sum(result)).toBeCloseTo(100, 10);
  });

  it('when all non-focus sliders are locked, focus cannot change', () => {
    // All others locked → no unlocked others to absorb delta → deficit = full change → focus stays put
    const s = sliders(60, 10, 10, 10, 10);
    const locked = new Set<SliderKey>([
      'ecoResources',
      'shipResources',
      'defenseResources',
      'researchResources',
    ]);
    const result = applySliderChange(s, 'industryResources', 90, 'industryResources', locked);
    // focus cannot rise because locked sliders can't absorb
    expect(result.industryResources).toBe(60);
    expect(result.ecoResources).toBe(10);
    expect(result.shipResources).toBe(10);
    expect(result.defenseResources).toBe(10);
    expect(result.researchResources).toBe(10);
    expect(sum(result)).toBeCloseTo(100, 10);
  });

  it('clamping still works correctly with locked sliders present', () => {
    // industry=50(focus), eco=5, ship=40(locked), defense=5, research=0
    // try to raise industry to 90: maxFocus = 100 - 40 = 60, so focus is clamped to 60
    // remainder=0, others=[eco,defense,research], currentOthersSum=10
    // diff=-10, delta=-10/3; eco: 5-10/3≈1.667, defense: 5-10/3≈1.667
    // research: 0-10/3→clamp→0, deficit=10/3; focus=60-10/3≈56.667
    const s = {
      industryResources: 50,
      ecoResources: 5,
      shipResources: 40,
      defenseResources: 5,
      researchResources: 0,
    };
    const locked = new Set<SliderKey>(['shipResources']);
    const result = applySliderChange(s, 'industryResources', 90, 'industryResources', locked);
    expect(result.shipResources).toBe(40); // frozen
    expect(result.researchResources).toBe(0); // clamped
    expect(result.ecoResources).toBeCloseTo(5 - 10 / 3, 10);
    expect(result.defenseResources).toBeCloseTo(5 - 10 / 3, 10);
    expect(result.industryResources).toBeCloseTo(60 - 10 / 3, 10); // 60 - deficit
    expect(sum(result)).toBeCloseTo(100, 10);
  });

  it('sum is always 100 with various locked combinations', () => {
    const initial = sliders(20, 20, 20, 20, 20);
    const lockCombinations: SliderKey[][] = [
      [],
      ['shipResources'],
      ['shipResources', 'defenseResources'],
      ['ecoResources', 'researchResources'],
    ];
    const values = [0, 25, 50, 75, 100];
    for (const lockList of lockCombinations) {
      const locked = new Set<SliderKey>(lockList);
      for (const value of values) {
        const result = applySliderChange(
          initial,
          'industryResources',
          value,
          'industryResources',
          locked
        );
        expect(sum(result), `locked=${lockList} value=${value}`).toBeCloseTo(100, 10);
      }
    }
  });
});

// ---- transferFocus ----

describe('transferFocus', () => {
  it('moves old focus value to new focus slider', () => {
    const s = sliders(80, 10, 5, 5, 0); // industry=80 focus
    const result = transferFocus(s, 'industryResources', 'ecoResources');
    expect(result.industryResources).toBe(0);
    expect(result.ecoResources).toBe(90); // 10 + 80
    expect(result.defenseResources).toBe(5);
    expect(result.shipResources).toBe(5);
    expect(result.researchResources).toBe(0);
    expect(sum(result)).toBeCloseTo(100, 10);
  });

  it('adds to new focus when it was already above zero', () => {
    const s = sliders(60, 20, 10, 10, 0);
    const result = transferFocus(s, 'industryResources', 'ecoResources');
    expect(result.industryResources).toBe(0);
    expect(result.ecoResources).toBe(80); // 20 + 60
    expect(sum(result)).toBeCloseTo(100, 10);
  });

  it('sets old focus to 0', () => {
    const s = sliders(100, 0, 0, 0, 0);
    const result = transferFocus(s, 'industryResources', 'researchResources');
    expect(result.industryResources).toBe(0);
    expect(result.researchResources).toBe(100);
    expect(sum(result)).toBeCloseTo(100, 10);
  });

  it('leaves all other sliders untouched', () => {
    const s = sliders(50, 20, 15, 10, 5);
    const result = transferFocus(s, 'industryResources', 'ecoResources');
    expect(result.defenseResources).toBe(15);
    expect(result.shipResources).toBe(10);
    expect(result.researchResources).toBe(5);
  });

  it('is a no-op when old and new focus are the same', () => {
    const s = sliders(60, 20, 10, 10, 0);
    const result = transferFocus(s, 'industryResources', 'industryResources');
    expect(result).toBe(s); // same reference — no new object
  });

  it('preserves sum to 100 even when new focus ends up above 100', () => {
    // industry=90, eco=10 → transfer industry to eco → eco=100, industry=0, sum=100
    const s = sliders(90, 10);
    const result = transferFocus(s, 'industryResources', 'ecoResources');
    expect(result.industryResources).toBe(0);
    expect(result.ecoResources).toBe(100);
    expect(sum(result)).toBeCloseTo(100, 10);
  });

  it('does not mutate the original sliders object', () => {
    const original = sliders(60, 20, 10, 10, 0);
    transferFocus(original, 'industryResources', 'ecoResources');
    expect(original.industryResources).toBe(60);
    expect(original.ecoResources).toBe(20);
  });

  it('transfers across all slider pairs', () => {
    const keys: SliderKey[] = [
      'shipResources',
      'defenseResources',
      'industryResources',
      'ecoResources',
      'researchResources',
    ];
    for (const oldK of keys) {
      for (const newK of keys) {
        if (oldK === newK) continue;
        const s = sliders(40, 30, 10, 10, 10);
        const result = transferFocus(s, oldK, newK);
        expect(sum(result), `transfer ${oldK} → ${newK}`).toBeCloseTo(100, 10);
      }
    }
  });
});
