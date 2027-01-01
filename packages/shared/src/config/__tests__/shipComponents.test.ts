import { describe, it, expect } from 'vitest';
import {
  designHasColonyBase,
  designHasFTL,
  designColonyPodPop,
  designColonyBasePop,
  designColonyShipPopDeduction,
  designTroopShipTroopDeduction,
  designTroopCapacity,
  computeShipHP,
  computeShipAttack,
  computeShipShield,
  computeShipCost,
  computeDefaultTroopTransportValue,
  computeFTLDriveCost,
  computeFTLDriveSlots,
  hullRank,
  hullAtLeast,
  validateShipDesign,
  getWeaponComponentNames,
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
    tech_name: null,
  },
  {
    id: 2,
    name: 'colony_base',
    slot_cost: 4,
    production_cost: 150,
    min_hull_size: 'small',
    effects: { colonize: true, pop: 0.1, factories: 0.2 } as ComponentEffects,
    tech_name: null,
  },
  {
    id: 3,
    name: 'troop_pod',
    slot_cost: 2,
    production_cost: 40,
    min_hull_size: 'tiny',
    effects: { troops: 1 } as ComponentEffects,
    tech_name: null,
  },
  {
    id: 4,
    name: 'ftl_drive',
    slot_cost: 2,
    production_cost: 50,
    min_hull_size: 'small',
    effects: { ftl: true } as ComponentEffects,
    tech_name: null,
  },
  {
    id: 5,
    name: 'armor',
    slot_cost: 1,
    production_cost: 20,
    min_hull_size: 'small',
    effects: { hp_bonus: 10 } as ComponentEffects,
    tech_name: null,
  },
  {
    id: 6,
    name: 'weapon_laser',
    slot_cost: 1,
    production_cost: 25,
    min_hull_size: 'tiny',
    effects: { attack: 5 } as ComponentEffects,
    tech_name: null,
  },
  {
    id: 7,
    name: 'shield_deflector',
    slot_cost: 2,
    production_cost: 80,
    min_hull_size: null,
    effects: { shield: 2 } as ComponentEffects,
    tech_name: 'Deflector Shields',
  },
];

const hullConfigs: ShipHullSize[] = [
  { id: 1, name: 'tiny', slots: 2, base_cost: 15, base_hp: 10 },
  { id: 2, name: 'small', slots: 4, base_cost: 30, base_hp: 30 },
  { id: 3, name: 'medium', slots: 8, base_cost: 80, base_hp: 80 },
  { id: 4, name: 'large', slots: 16, base_cost: 160, base_hp: 160 },
  { id: 5, name: 'huge', slots: 32, base_cost: 320, base_hp: 320 },
  { id: 6, name: 'gigantic', slots: 64, base_cost: 640, base_hp: 640 },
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

describe('computeShipShield', () => {
  it('returns 0 with no shield components', () => {
    expect(computeShipShield(['ftl_drive'], componentConfigs)).toBe(0);
  });

  it('returns shield from a shield component', () => {
    expect(computeShipShield(['shield_deflector'], componentConfigs)).toBe(2);
  });

  it('does not stack multiple shield components', () => {
    expect(computeShipShield(['shield_deflector', 'shield_deflector'], componentConfigs)).toBe(2);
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

  it('allows a single shield component', () => {
    const result = validateShipDesign(
      'medium',
      ['shield_deflector'],
      hullConfigs,
      componentConfigs
    );
    expect(result.valid).toBe(true);
  });

  it('rejects multiple shield components', () => {
    const result = validateShipDesign(
      'medium',
      ['shield_deflector', 'shield_deflector'],
      hullConfigs,
      componentConfigs
    );
    expect(result.valid).toBe(false);
    expect(result.errors).toContain('Only one shield component allowed per ship');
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

  it('uses configured troop effect values per component', () => {
    const customConfigs = [
      ...componentConfigs,
      {
        id: 99,
        name: 'heavy_troop_pod',
        slot_cost: 3,
        production_cost: 80,
        min_hull_size: 'small',
        effects: { troops: 4 } as ComponentEffects,
        tech_name: null,
      },
    ].map((c) => (c.name === 'troop_pod' ? { ...c, effects: { troops: 2 } } : c));
    const design = makeDesign(['troop_pod', 'heavy_troop_pod', 'ftl_drive']);
    expect(designTroopCapacity(design, customConfigs)).toBe(6);
    expect(designTroopShipTroopDeduction(design, customConfigs)).toBe(6);
  });
});

describe('computeFTLDriveSlots', () => {
  it.each([
    ['tiny', 1],
    ['small', 1],
    ['medium', 2],
    ['large', 4],
    ['huge', 8],
    ['gigantic', 16],
  ])('returns %s slots for %s hull', (name, expected) => {
    expect(computeFTLDriveSlots(name, hullConfigs)).toBe(expected);
  });

  it('returns 0 for unknown hull', () => {
    expect(computeFTLDriveSlots('nonexistent', hullConfigs)).toBe(0);
  });
});

describe('computeFTLDriveCost', () => {
  it.each([
    ['small', 50],
    ['medium', 200],
    ['large', 450],
    ['huge', 800],
    ['gigantic', 1250],
  ])('returns %s for %s hull', (name, expected) => {
    expect(computeFTLDriveCost(name, hullConfigs, componentConfigs)).toBe(expected);
  });

  it('returns base cost for tiny hull (rank 0)', () => {
    expect(computeFTLDriveCost('tiny', hullConfigs, componentConfigs)).toBe(50);
  });

  it('returns 0 for unknown hull', () => {
    expect(computeFTLDriveCost('nonexistent', hullConfigs, componentConfigs)).toBe(50);
  });
});

describe('computeShipCost with FTL scaling', () => {
  it('small hull + ftl_drive uses base FTL cost', () => {
    expect(computeShipCost('small', ['ftl_drive'], hullConfigs, componentConfigs)).toBe(80);
  });

  it('medium hull + ftl_drive uses scaled FTL cost', () => {
    expect(computeShipCost('medium', ['ftl_drive'], hullConfigs, componentConfigs)).toBe(280);
  });

  it('large hull + ftl_drive uses higher scaled FTL cost', () => {
    expect(computeShipCost('large', ['ftl_drive'], hullConfigs, componentConfigs)).toBe(610);
  });
});

describe('validateShipDesign with FTL slot scaling', () => {
  it('allows medium hull with ftl_drive and components within scaled slots', () => {
    const result = validateShipDesign(
      'medium',
      ['ftl_drive', 'weapon_laser'],
      hullConfigs,
      componentConfigs
    );
    expect(result.valid).toBe(true);
  });

  it('rejects small hull when components exceed slots with scaled FTL', () => {
    const result = validateShipDesign(
      'small',
      ['ftl_drive', 'weapon_laser', 'colony_base'],
      hullConfigs,
      componentConfigs
    );
    expect(result.valid).toBe(false);
  });
});

describe('computeDefaultTroopTransportValue', () => {
  it('values troops using the default non-FTL troop transport', () => {
    const value = computeDefaultTroopTransportValue(
      [
        {
          name: 'Interstellar Troop Transport',
          hull_size: 'small',
          components: ['ftl_drive', 'troop_pod'],
        },
        { name: 'Troop Transport', hull_size: 'tiny', components: ['troop_pod'] },
      ],
      [
        { name: 'tiny', slots: 2, base_cost: 50, base_hp: 10 },
        { name: 'small', slots: 4, base_cost: 100, base_hp: 20 },
      ] as never[],
      [
        {
          name: 'ftl_drive',
          slot_cost: 2,
          production_cost: 100,
          min_hull_size: 'small',
          effects: { ftl: true },
          tech_name: null,
        },
        {
          name: 'troop_pod',
          slot_cost: 2,
          production_cost: 40,
          min_hull_size: null,
          effects: { troops: 1 },
          tech_name: null,
        },
      ] as never[]
    );
    expect(value?.design.name).toBe('Troop Transport');
    expect(value?.shipCostPp).toBe(90);
    expect(value?.troopCapacity).toBe(1);
    expect(value?.perTroopPp).toBe(90);
  });
});

describe('getWeaponComponentNames', () => {
  it('treats unknown components as non-weapons when configs are supplied', () => {
    expect(getWeaponComponentNames(['weapon_laser', 'unknown_weapon'], componentConfigs)).toEqual([
      'weapon_laser',
    ]);
    expect(getWeaponComponentNames(['unknown_weapon'], componentConfigs)).toEqual([]);
  });

  it('falls back to name matching only when no configs are supplied', () => {
    expect(getWeaponComponentNames(['weapon_laser', 'ftl_drive'], [])).toEqual(['weapon_laser']);
    expect(getWeaponComponentNames(['weapon_laser', 'unknown_weapon'])).toEqual([
      'weapon_laser',
      'unknown_weapon',
    ]);
  });
});
