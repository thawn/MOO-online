import { describe, it, expect } from 'vitest';
import {
  designHasColonyBase,
  designHasFTL,
  designColonyPodPop,
  designColonyBasePop,
  designColonyShipPopDeduction,
  designTroopShipTroopDeduction,
  computeShipHP,
  computeShipAttack,
  hullRank,
  hullAtLeast,
  validateShipDesign,
} from '../shipComponents.js';
import type {
  ShipDesign,
  ShipComponent,
  ComponentEffects,
  ShipHullSize,
} from '../../types/ship.js';

function makeDesign(components: string[]): ShipDesign {
  return {
    id: 1,
    name: 'Test Ship',
    hull_size: 'medium',
    components,
    owner_id: 1,
  };
}

const componentConfigs: ShipComponent[] = [
  {
    id: 1,
    name: 'colony_pod',
    slot_cost: 2,
    production_cost: 30,
    min_hull_size: 'tiny',
    effects: { transport_pop: 0.1 } as ComponentEffects,
    tech_id: null,
  },
  {
    id: 2,
    name: 'colony_base',
    slot_cost: 4,
    production_cost: 150,
    min_hull_size: 'small',
    effects: { colonize: true, pop: 0.1, factories: 0.2 } as ComponentEffects,
    tech_id: null,
  },
  {
    id: 3,
    name: 'troop_pod',
    slot_cost: 2,
    production_cost: 40,
    min_hull_size: 'tiny',
    effects: { troops: 1 } as ComponentEffects,
    tech_id: null,
  },
  {
    id: 4,
    name: 'ftl_drive',
    slot_cost: 2,
    production_cost: 50,
    min_hull_size: 'small',
    effects: { ftl: true } as ComponentEffects,
    tech_id: null,
  },
  {
    id: 5,
    name: 'armor',
    slot_cost: 1,
    production_cost: 20,
    min_hull_size: 'small',
    effects: { hp_bonus: 10 } as ComponentEffects,
    tech_id: null,
  },
  {
    id: 6,
    name: 'weapon_laser',
    slot_cost: 1,
    production_cost: 25,
    min_hull_size: 'tiny',
    effects: { attack: 5 } as ComponentEffects,
    tech_id: null,
  },
];

const hullConfigs: ShipHullSize[] = [
  { id: 1, name: 'tiny', slots: 2, base_cost: 15, base_hp: 10 },
  { id: 2, name: 'small', slots: 4, base_cost: 30, base_hp: 30 },
  { id: 3, name: 'medium', slots: 8, base_cost: 80, base_hp: 80 },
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
    expect(designColonyPodPop(makeDesign(['colony_pod', 'colony_pod']), componentConfigs, 1)).toBe(
      0.2
    );
  });

  for (const mult of [1, 2, 4, 8, 16]) {
    it(`applies multiplier ${mult}x correctly`, () => {
      expect(designColonyPodPop(makeDesign(['colony_pod']), componentConfigs, mult)).toBe(
        0.1 * mult
      );
    });
  }

  it('combines pods and multiplier', () => {
    expect(designColonyPodPop(makeDesign(['colony_pod', 'colony_pod']), componentConfigs, 8)).toBe(
      0.2 * 8
    );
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
    expect(
      designColonyShipPopDeduction(makeDesign(['ftl_drive', 'weapon_laser']), componentConfigs, 1)
    ).toBe(0);
  });

  it('returns 0.1 for single colony_pod', () => {
    expect(designColonyShipPopDeduction(makeDesign(['colony_pod']), componentConfigs, 1)).toBe(0.1);
  });

  it('returns 0.1 for single colony_base', () => {
    expect(designColonyShipPopDeduction(makeDesign(['colony_base']), componentConfigs, 1)).toBe(
      0.1
    );
  });

  it('returns sum of pods and base', () => {
    expect(
      designColonyShipPopDeduction(makeDesign(['colony_pod', 'colony_base']), componentConfigs, 1)
    ).toBe(0.2);
  });

  it('applies multiplier to combined deduction', () => {
    expect(
      designColonyShipPopDeduction(makeDesign(['colony_pod', 'colony_base']), componentConfigs, 4)
    ).toBeCloseTo(0.8); // (0.1 + 0.1) * 4
  });

  it('handles multiple pods with high multiplier', () => {
    expect(
      designColonyShipPopDeduction(
        makeDesign(['colony_pod', 'colony_pod', 'colony_pod']),
        componentConfigs,
        16
      )
    ).toBeCloseTo(4.8); // 0.3 * 16
  });
});

describe('designHasFTL', () => {
  it('returns true when design has ftl_drive', () => {
    expect(designHasFTL(makeDesign(['ftl_drive']))).toBe(true);
  });

  it('returns false when design lacks ftl_drive', () => {
    expect(designHasFTL(makeDesign(['weapon_laser']))).toBe(false);
  });

  it('returns true with multiple components including ftl', () => {
    expect(designHasFTL(makeDesign(['ftl_drive', 'weapon_laser']))).toBe(true);
  });
});

describe('computeShipHP', () => {
  it('returns base hull HP with no armor', () => {
    expect(computeShipHP('medium', ['ftl_drive'], hullConfigs, componentConfigs)).toBe(80);
  });

  it('adds armor hp_bonus to base', () => {
    expect(computeShipHP('medium', ['ftl_drive', 'armor'], hullConfigs, componentConfigs)).toBe(90);
  });

  it('returns 0 for unknown hull', () => {
    expect(computeShipHP('unknown', ['ftl_drive'], hullConfigs, componentConfigs)).toBe(0);
  });
});

describe('computeShipAttack', () => {
  it('returns 0 with no weapons', () => {
    expect(computeShipAttack(['ftl_drive'], componentConfigs)).toBe(0);
  });

  it('sums attack from weapons', () => {
    expect(computeShipAttack(['weapon_laser'], componentConfigs)).toBe(5);
  });

  it('sums multiple weapons', () => {
    expect(computeShipAttack(['weapon_laser', 'weapon_laser'], componentConfigs)).toBe(10);
  });
});

describe('hullRank', () => {
  it('returns correct rank for known hulls', () => {
    expect(hullRank('tiny')).toBe(0);
    expect(hullRank('small')).toBe(1);
    expect(hullRank('medium')).toBe(2);
  });

  it('returns -1 for unknown hull', () => {
    expect(hullRank('nonexistent')).toBe(-1);
  });
});

describe('hullAtLeast', () => {
  it('returns true for equal hulls', () => {
    expect(hullAtLeast('medium', 'medium')).toBe(true);
  });

  it('returns true for larger hull', () => {
    expect(hullAtLeast('medium', 'small')).toBe(true);
  });

  it('returns false for smaller hull', () => {
    expect(hullAtLeast('small', 'medium')).toBe(false);
  });
});

describe('validateShipDesign', () => {
  it('validates a correct design', () => {
    const result = validateShipDesign('medium', ['ftl_drive'], hullConfigs, componentConfigs);
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('rejects unknown hull', () => {
    const result = validateShipDesign('nonexistent', ['ftl_drive'], hullConfigs, componentConfigs);
    expect(result.valid).toBe(false);
  });

  it('rejects unknown component', () => {
    const result = validateShipDesign('medium', ['nonexistent'], hullConfigs, componentConfigs);
    expect(result.valid).toBe(false);
  });

  it('rejects component exceeding slot capacity', () => {
    const result = validateShipDesign(
      'tiny',
      ['ftl_drive', 'colony_base'],
      hullConfigs,
      componentConfigs
    );
    expect(result.valid).toBe(false);
  });

  it('rejects component below min hull size', () => {
    const result = validateShipDesign('tiny', ['colony_base'], hullConfigs, componentConfigs);
    expect(result.valid).toBe(false);
  });
});

describe('designTroopShipTroopDeduction', () => {
  it('returns 0 for non-troop design', () => {
    expect(
      designTroopShipTroopDeduction(makeDesign(['ftl_drive', 'weapon_laser']), componentConfigs)
    ).toBe(0);
  });

  it('returns 1 for single troop_pod', () => {
    expect(designTroopShipTroopDeduction(makeDesign(['troop_pod']), componentConfigs)).toBe(1);
  });

  it('returns 2 for two troop_pods', () => {
    expect(
      designTroopShipTroopDeduction(makeDesign(['troop_pod', 'troop_pod']), componentConfigs)
    ).toBe(2);
  });

  it('returns 0 for design with ftl_drive and troop_pod', () => {
    expect(
      designTroopShipTroopDeduction(makeDesign(['ftl_drive', 'troop_pod']), componentConfigs)
    ).toBe(1);
  });

  it('ignores colony_pod and weapon components', () => {
    expect(
      designTroopShipTroopDeduction(makeDesign(['colony_pod', 'weapon_laser']), componentConfigs)
    ).toBe(0);
  });
});
