/**
 * Tests for combatEstimate.ts — deterministic combat estimation utilities.
 *
 * Coverage targets: computeShipDps, computeFleetStrength, computeFleetCapacity,
 * estimateInvasionFeasibility.
 */

import { describe, expect, it } from 'vitest';
import { computeShipDps, computeFleetStrength, computeFleetCapacity } from '../combatEstimate';
import {
  estimateInvasionFeasibility,
  estimateMinimumInvasionTroops,
  estimateSpaceBattleLosses,
} from '../combatEstimate';
import type { Ship, ShipDesign, ShipComponent } from '../../types/ship';

// ─── Local fixtures ───────────────────────────────────────────────────────

function makeDesign(components: string[] = []): ShipDesign {
  return { id: 1, name: 'Scout', hull_size: 'tiny', components, owner_id: 1 };
}

let _shipId = 1;
function makeShip(overrides: Partial<Ship> = {}): Ship {
  return {
    id: _shipId++,
    owner_id: 1,
    design_id: 1,
    name: 'Ship1',
    location_type: 'star',
    location_id: 1,
    star_id: 1,
    dest_star_id: null,
    transit_progress: 0,
    origin_x: null,
    origin_y: null,
    hp: 100,
    max_hp: 100,
    is_retreating: false,
    is_stand_down: false,
    is_blockading: false,
    dispatched_this_turn: 0,
    fleet_id: null,
    ...overrides,
    design: overrides.design ?? makeDesign(),
  };
}

const TEST_CONFIGS: ShipComponent[] = [
  {
    id: 1,
    name: 'weapon_laser',
    slot_cost: 2,
    production_cost: 40,
    min_hull_size: null,
    effects: { attack: 3 },
    tech_name: null,
  },
  {
    id: 2,
    name: 'shield',
    slot_cost: 1,
    production_cost: 20,
    min_hull_size: null,
    effects: {},
    tech_name: null,
  },
  {
    id: 3,
    name: 'troop_pod',
    slot_cost: 1,
    production_cost: 30,
    min_hull_size: null,
    effects: { troops: 1 },
    tech_name: null,
  },
  {
    id: 4,
    name: 'colony_pod',
    slot_cost: 1,
    production_cost: 25,
    min_hull_size: null,
    effects: { transport_pop: 0.1 },
    tech_name: null,
  },
  {
    id: 5,
    name: 'fire_power',
    slot_cost: 2,
    production_cost: 50,
    min_hull_size: null,
    effects: {},
    tech_name: null,
  },
];

// ─── computeShipDps ───────────────────────────────────────────────────────

describe('computeShipDps', () => {
  it('returns 0 when ship has no design', () => {
    const s = makeShip({ design: undefined });
    expect(computeShipDps(s, TEST_CONFIGS)).toBe(0);
  });

  it('returns 0 when ship has no components list', () => {
    const s = makeShip();
    expect(computeShipDps(s, TEST_CONFIGS)).toBe(0);
  });

  it('computes DPS from weapon components', () => {
    const s = makeShip({ design: makeDesign(['weapon_laser', 'weapon_laser']) });
    const dps = computeShipDps(s, TEST_CONFIGS);
    expect(dps).toBe(6);
  });

  it('returns 0 when components are non-weapon', () => {
    const s = makeShip({ design: makeDesign(['shield']) });
    expect(computeShipDps(s, TEST_CONFIGS)).toBe(0);
  });
});

// ─── computeFleetStrength ─────────────────────────────────────────────────

describe('computeFleetStrength', () => {
  it('returns zero fleet for empty ships array', () => {
    const strength = computeFleetStrength([], []);
    expect(strength).toEqual({ totalAttack: 0, totalHp: 0, armedShips: 0, armedCount: 0 });
  });

  it('aggregates attack and hp across multiple ships', () => {
    const s1 = makeShip({});
    const s2 = makeShip({});
    const strength = computeFleetStrength([s1, s2], TEST_CONFIGS);
    expect(strength.totalHp).toBe(200);
    expect(strength.totalAttack).toBe(0);
  });

  it('counts armed ships correctly', () => {
    const armed = makeShip({ design: makeDesign(['weapon_laser']), hp: 100 });
    const unarmed = makeShip({ hp: 100 });
    const strength = computeFleetStrength([armed, unarmed], TEST_CONFIGS);
    expect(strength.armedCount).toBe(1);
    expect(strength.armedShips).toBe(1);
  });

  it('has armedCount and armedShips as synonyms', () => {
    const armed = makeShip({ design: makeDesign(['weapon_laser']), hp: 100 });
    const strength = computeFleetStrength([armed], TEST_CONFIGS);
    expect(strength.armedCount).toBe(strength.armedShips);
  });
});

// ─── computeFleetCapacity ─────────────────────────────────────────────────

describe('computeFleetCapacity', () => {
  it('returns zero capacity for empty ships', () => {
    const capacity = computeFleetCapacity([], []);
    expect(capacity).toEqual({ troopPods: 0, colonyPods: 0, transportCount: 0, troopCapacity: 0 });
  });

  it('counts troop pods per ship', () => {
    const troopsOnly = makeShip({ design: makeDesign(['troop_pod']) });
    const capacity = computeFleetCapacity([troopsOnly], TEST_CONFIGS);
    expect(capacity.troopPods).toBe(1);
    expect(capacity.troopCapacity).toBe(1);
  });

  it('uses loaded troops (empty ship contributes 0)', () => {
    const empty = makeShip({ design: makeDesign(['troop_pod']), troops: 0 });
    const partial = makeShip({ design: makeDesign(['troop_pod', 'troop_pod']), troops: 1 });
    const capacity = computeFleetCapacity([empty, partial], TEST_CONFIGS);
    expect(capacity.troopPods).toBe(3);
    expect(capacity.troopCapacity).toBe(1);
  });

  it('uses configured troop effects for troop capacity', () => {
    const troop = makeShip({ design: makeDesign(['troop_pod', 'troop_pod']) });
    const customConfigs = TEST_CONFIGS.map((c) =>
      c.name === 'troop_pod' ? { ...c, effects: { troops: 4 } } : c
    );
    const capacity = computeFleetCapacity([troop], customConfigs);
    expect(capacity.troopPods).toBe(2);
    expect(capacity.troopCapacity).toBe(8);
  });

  it('counts colony pods per ship', () => {
    const colony = makeShip({ design: makeDesign(['colony_pod', 'colony_pod']) });
    const capacity = computeFleetCapacity([colony], TEST_CONFIGS);
    expect(capacity.colonyPods).toBe(2);
  });

  it('counts transport ships (at least one pod type)', () => {
    const troop = makeShip({ design: makeDesign(['troop_pod']) });
    const colony = makeShip({ design: makeDesign(['colony_pod']) });
    const fighter = makeShip({ design: makeDesign(['fire_power']) });
    const capacity = computeFleetCapacity([troop, colony, fighter], TEST_CONFIGS);
    expect(capacity.transportCount).toBe(2);
  });

  it('sums pods across mixed fleet', () => {
    const troop1 = makeShip({ design: makeDesign(['troop_pod', 'troop_pod']) });
    const colony1 = makeShip({ design: makeDesign(['colony_pod']) });
    const mixed = makeShip({ design: makeDesign(['troop_pod', 'colony_pod']) });
    const capacity = computeFleetCapacity([troop1, colony1, mixed], TEST_CONFIGS);
    expect(capacity.troopPods).toBe(3);
    expect(capacity.colonyPods).toBe(2);
    expect(capacity.transportCount).toBe(3);
  });

  it('handles ships with no design', () => {
    const noDesign = makeShip({ design: undefined });
    const capacity = computeFleetCapacity([noDesign], []);
    expect(capacity).toEqual({ troopPods: 0, colonyPods: 0, transportCount: 0, troopCapacity: 0 });
  });
});

// ─── estimateInvasionFeasibility ──────────────────────────────────────────

describe('estimateInvasionFeasibility', () => {
  it('returns viable when attacker has overwhelming force', () => {
    const result = estimateInvasionFeasibility(100, 10, 10, 2, 0);
    expect(result.viable).toBe(true);
    expect(result.attackerWon).toBe(true);
  });

  it('returns non-viable when attacker has no troops', () => {
    const result = estimateInvasionFeasibility(0, 10, 50, 2, 0);
    expect(result.viable).toBe(false);
    expect(result.attackerWon).toBe(false);
  });

  it('increases rounds with stronger defenders', () => {
    const weakDef = estimateInvasionFeasibility(50, 10, 5, 2, 0);
    const strongDef = estimateInvasionFeasibility(50, 10, 50, 5, 0);
    expect(strongDef.rounds).toBeGreaterThanOrEqual(weakDef.rounds);
  });

  it('sets requiresReinforcements when attacker has <50% defender troops', () => {
    const result = estimateInvasionFeasibility(5, 10, 50, 2, 0);
    if (!result.attackerWon) {
      expect(result.requiresReinforcements).toBe(true);
    }
  });

  it('does not set requiresReinforcements when attacker wins easily', () => {
    const result = estimateInvasionFeasibility(100, 10, 10, 2, 0);
    if (result.attackerWon) {
      expect(result.requiresReinforcements).toBe(false);
    }
  });

  it('includes planet defense in calculation', () => {
    const noDefense = estimateInvasionFeasibility(50, 10, 10, 2, 0);
    const heavyDefense = estimateInvasionFeasibility(50, 10, 10, 2, 100);
    expect(heavyDefense.defenderSurvivors).toBeLessThanOrEqual(noDefense.defenderSurvivors);
  });

  it('returns attackerSurvivors and defenderSurvivors counts', () => {
    const result = estimateInvasionFeasibility(200, 10, 10, 2, 0);
    expect(result.attackerSurvivors).toBeGreaterThanOrEqual(0);
    expect(result.defenderSurvivors).toBeGreaterThanOrEqual(0);
  });

  it('is deterministic via PLANNING_RNG', () => {
    const r1 = estimateInvasionFeasibility(50, 5, 20, 3, 10);
    const r2 = estimateInvasionFeasibility(50, 5, 20, 3, 10);
    expect(r1.viable).toBe(r2.viable);
    expect(r1.attackerSurvivors).toBe(r2.attackerSurvivors);
  });
});

describe('estimateMinimumInvasionTroops', () => {
  it('finds a winning force and reports survivors/losses', () => {
    const result = estimateMinimumInvasionTroops(1, 5, 1, 0);
    expect(result.viable).toBe(true);
    expect(result.requiredTroops).toBeGreaterThan(5);
    expect(result.troopLosses).toBeGreaterThan(0);
    expect(result.requiredTroops).toBeGreaterThanOrEqual(result.attackerSurvivors);
    expect(estimateInvasionFeasibility(result.requiredTroops, 1, 5, 1, 0).viable).toBe(true);
  });

  it('requires more troops when planet defense boosts defenders', () => {
    const noDefense = estimateMinimumInvasionTroops(1, 5, 1, 0);
    const defended = estimateMinimumInvasionTroops(1, 5, 1, 5);
    expect(defended.requiredTroops).toBeGreaterThan(noDefense.requiredTroops);
  });

  it('is deterministic', () => {
    expect(estimateMinimumInvasionTroops(1, 5, 1, 2)).toEqual(
      estimateMinimumInvasionTroops(1, 5, 1, 2)
    );
  });

  it('handles non-monotonic deterministic combat near the threshold', () => {
    // These combinations previously made binary search return viable=false
    // even though a winning force exists.
    for (const [defenderTroops, defense] of [
      [1, 1],
      [9, 1],
      [20, 5],
    ] as const) {
      const result = estimateMinimumInvasionTroops(1, defenderTroops, 1, defense);
      expect(result.viable).toBe(true);
      expect(
        estimateInvasionFeasibility(result.requiredTroops, 1, defenderTroops, 1, defense).viable
      ).toBe(true);
    }
  });
});

describe('estimateSpaceBattleLosses', () => {
  const hulls = [{ name: 'small', slots: 4, base_cost: 100, base_hp: 20 }] as never[];
  const components = TEST_CONFIGS.map((c) =>
    c.name === 'weapon_laser' ? { ...c, effects: { attack: 10 } } : c
  );

  it('reports own losses and whether defenders remain', () => {
    const attackers = [
      makeShip({ owner_id: 1, hp: 20, max_hp: 20, design: makeDesign(['weapon_laser']) }),
      makeShip({ owner_id: 1, hp: 20, max_hp: 20, design: makeDesign(['weapon_laser']) }),
    ];
    const defenders = [
      makeShip({ owner_id: 2, hp: 20, max_hp: 20, design: makeDesign(['weapon_laser']) }),
    ];
    const result = estimateSpaceBattleLosses({
      attackers,
      defenders,
      componentConfigs: components,
      hullConfigs: hulls,
      starName: 'Test',
      starId: 1,
    });
    expect(result.attackerWon).toBe(true);
    expect(result.defenderLostShipIds).toHaveLength(1);
    expect(result.attackerLostShipIds.length).toBeLessThanOrEqual(1);
  });

  it('includes planetary defense in the defender-remaining check', () => {
    const attacker = makeShip({
      owner_id: 1,
      hp: 20,
      max_hp: 20,
      design: makeDesign(['weapon_laser']),
    });
    const result = estimateSpaceBattleLosses({
      attackers: [attacker],
      defenders: [],
      componentConfigs: components,
      hullConfigs: hulls,
      starName: 'Test',
      starId: 1,
      planetDefenses: [{ planetId: 10, planetName: 'P', ownerId: 2, defense: 5 }],
    });
    expect(result.attackerWon).toBe(false);
    expect(result.defenseRemaining[10]).toBeGreaterThan(0);
    expect(result.attackerLostShipIds).toContain(attacker.id);
  });
});
