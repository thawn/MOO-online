import { describe, it, expect } from 'vitest';
import { designHasColonyBase, designColonyPodPop, designColonyBasePop, designColonyShipPopDeduction } from '../shipComponents.js';
import type { ShipDesign, ShipComponent, ComponentEffects } from '../../types/ship.js';

function makeDesign(components: string[]): ShipDesign {
  return {
    id: 1,
    name: 'Test Ship',
    hull_size: 'medium',
    components,
    is_predefined: 1,
    owner_id: null,
  };
}

const componentConfigs: ShipComponent[] = [
  { id: 1, name: 'colony_pod', slot_cost: 2, production_cost: 30, min_hull_size: 'tiny', effects: { transport_pop: 0.1 } as ComponentEffects, tech_id: null },
  { id: 2, name: 'colony_base', slot_cost: 4, production_cost: 150, min_hull_size: 'small', effects: { colonize: true, pop: 0.1, factories: 0.2 } as ComponentEffects, tech_id: null },
  { id: 3, name: 'ftl_drive', slot_cost: 2, production_cost: 50, min_hull_size: 'small', effects: { ftl: true } as ComponentEffects, tech_id: null },
];

describe('designHasColonyBase', () => {
  it('returns true for standard colony_base', () => {
    expect(designHasColonyBase(makeDesign(['colony_base']))).toBe(true);
  });

  it('returns true with other components', () => {
    expect(designHasColonyBase(makeDesign(['ftl_drive', 'colony_base']))).toBe(true);
  });

  it('returns false when no colony base', () => {
    expect(designHasColonyBase(makeDesign(['ftl_drive', 'weapon_laser']))).toBe(false);
  });
});

describe('designColonyPodPop', () => {
  it('returns base capacity with no pods', () => {
    expect(designColonyPodPop(makeDesign(['ftl_drive']), componentConfigs, 1)).toBe(0);
  });

  it('returns 0.1 per pod at multiplier 1', () => {
    expect(designColonyPodPop(makeDesign(['colony_pod']), componentConfigs, 1)).toBe(0.1);
  });

  it('returns 0.2 for two pods at multiplier 1', () => {
    expect(designColonyPodPop(makeDesign(['colony_pod', 'colony_pod']), componentConfigs, 1)).toBe(0.2);
  });

  for (const mult of [1, 2, 4, 8, 16]) {
    it(`applies multiplier ${mult}x correctly`, () => {
      expect(designColonyPodPop(makeDesign(['colony_pod']), componentConfigs, mult)).toBe(0.1 * mult);
    });
  }

  it('combines pods and multiplier', () => {
    expect(designColonyPodPop(makeDesign(['colony_pod', 'colony_pod']), componentConfigs, 8)).toBe(0.2 * 8);
  });
});

describe('designColonyBasePop', () => {
  it('returns base values at multiplier 1', () => {
    const result = designColonyBasePop(componentConfigs, 1);
    expect(result).toEqual({ pop: 0.1, factories: 0.2 });
  });

  for (const mult of [1, 2, 4, 8, 16]) {
    it(`applies multiplier ${mult}x to pop and factories`, () => {
      const result = designColonyBasePop(componentConfigs, mult);
      expect(result).toEqual({ pop: 0.1 * mult, factories: 0.2 * mult });
    });
  }
});

describe('designColonyShipPopDeduction', () => {
  it('returns 0 for non-colony design', () => {
    expect(designColonyShipPopDeduction(makeDesign(['ftl_drive', 'weapon_laser']), componentConfigs, 1)).toBe(0);
  });

  it('returns 0.1 for single colony_pod', () => {
    expect(designColonyShipPopDeduction(makeDesign(['colony_pod']), componentConfigs, 1)).toBe(0.1);
  });

  it('returns 0.1 for single colony_base', () => {
    expect(designColonyShipPopDeduction(makeDesign(['colony_base']), componentConfigs, 1)).toBe(0.1);
  });

  it('returns sum of pods and base', () => {
    expect(designColonyShipPopDeduction(makeDesign(['colony_pod', 'colony_base']), componentConfigs, 1)).toBe(0.2);
  });

  it('applies multiplier to combined deduction', () => {
    expect(designColonyShipPopDeduction(
      makeDesign(['colony_pod', 'colony_base']),
      componentConfigs,
      4,
    )).toBeCloseTo(0.8); // (0.1 + 0.1) * 4
  });

  it('handles multiple pods with high multiplier', () => {
    expect(designColonyShipPopDeduction(
      makeDesign(['colony_pod', 'colony_pod', 'colony_pod']),
      componentConfigs,
      16,
    )).toBeCloseTo(4.8); // 0.3 * 16
  });
});
