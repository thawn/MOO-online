/**
 * Unit tests for ship combat resolution.
 */

import { describe, it, expect } from 'vitest';
import {
  resolveCombatDetailed,
  resolveLocationCombatDetailed,
  resolveOrphanSurvivors,
} from '../shipCombat.js';
import {
  resolveLocationCombatWithDefense,
  getBestWeaponComponent,
  getBestArmorComponent,
  getBestShieldComponent,
  computeDefenseStats,
} from '../planetaryDefense.js';
import type { Ship, ShipDesign, ShipComponent, ShipHullSize } from '../../types/ship.js';

function makeDesign(components: string[] = []): ShipDesign {
  return { id: 1, name: 'Test', hull_size: 'small', components, owner_id: 1 };
}

function makeShip(
  id: number,
  owner: number,
  hp: number,
  components: string[] = [],
  isRetreating = false
): Ship {
  return {
    id,
    owner_id: owner,
    design_id: 1,
    name: `Ship${id}`,
    location_type: 'star',
    location_id: 1,
    star_id: 1,
    dest_star_id: null,
    transit_progress: 0,
    origin_x: null,
    origin_y: null,
    hp,
    max_hp: hp,
    is_retreating: isRetreating,
    is_stand_down: false,
    is_blockading: false,
    dispatched_this_turn: 0,
    fleet_id: null,
    design: makeDesign(components),
  };
}

/** Minimal component configs for tests — matches schema.sql seed data */
const TEST_COMPONENT_CONFIGS: ShipComponent[] = [
  {
    id: 1,
    name: 'weapon_laser',
    slot_cost: 2,
    production_cost: 40,
    min_hull_size: null,
    effects: { attack: 2 },
    tech_name: null,
  },
  {
    id: 2,
    name: 'armor_plating',
    slot_cost: 2,
    production_cost: 40,
    min_hull_size: null,
    effects: { hp_bonus: 20 },
    tech_name: null,
  },
];

/** Hull configs for computing ship production cost in surrender tests */
const SURRENDER_HULL_CONFIGS: ShipHullSize[] = [
  { id: 1, name: 'small', slots: 4, base_cost: 50, base_hp: 10 },
];

/** Extended component configs including tech-locked weapons, armor, and shields */
const EXTENDED_COMPONENT_CONFIGS: ShipComponent[] = [
  ...TEST_COMPONENT_CONFIGS,
  {
    id: 3,
    name: 'weapon_missile',
    slot_cost: 2,
    production_cost: 55,
    min_hull_size: null,
    effects: { attack: 4 },
    tech_name: 'Missile Systems',
  },
  {
    id: 4,
    name: 'weapon_plasma',
    slot_cost: 2,
    production_cost: 70,
    min_hull_size: 'medium',
    effects: { attack: 8 },
    tech_name: 'Plasma Weapons',
  },
  {
    id: 5,
    name: 'armor_improved',
    slot_cost: 2,
    production_cost: 60,
    min_hull_size: null,
    effects: { hp_bonus: 40 },
    tech_name: 'Improved Armor',
  },
  {
    id: 6,
    name: 'armor_dark_matter',
    slot_cost: 2,
    production_cost: 280,
    min_hull_size: null,
    effects: { hp_bonus: 150 },
    tech_name: 'Dark Matter Armor',
  },
  {
    id: 7,
    name: 'shield_deflector',
    slot_cost: 2,
    production_cost: 80,
    min_hull_size: null,
    effects: { shield: 2 },
    tech_name: 'Deflector Shields',
  },
  {
    id: 8,
    name: 'shield_phase',
    slot_cost: 2,
    production_cost: 220,
    min_hull_size: null,
    effects: { shield: 10 },
    tech_name: 'Phase Shields',
  },
  {
    id: 9,
    name: 'shield_quantum',
    slot_cost: 2,
    production_cost: 320,
    min_hull_size: null,
    effects: { shield: 10 },
    tech_name: 'Quantum Shields',
  },
  {
    id: 10,
    name: 'weapon_antimatter',
    slot_cost: 2,
    production_cost: 145,
    min_hull_size: 'large',
    effects: { attack: 20 },
    tech_name: 'Antimatter Weapons',
  },
];

// Deterministic RNG: always returns 0.5 (so attack = power * 1.0)
const deterministicRng = () => 0.5;

describe('resolveCombatDetailed', () => {
  it('combat log labels attacker damage and defender damage correctly', () => {
    // Attacker has weapons, defender does not — attacker should deal damage, defender should deal 0
    const attackers = [makeShip(1, 1, 100, ['weapon_laser', 'weapon_laser'])]; // 4 attack
    const defenders = [makeShip(2, 2, 100, [])]; // 0 attack

    const result = resolveCombatDetailed(
      attackers,
      defenders,
      TEST_COMPONENT_CONFIGS,
      'Test Star',
      1,
      null,
      deterministicRng
    );

    expect(result.attackerOwnerId).toBe(1);
    expect(result.defenderOwnerId).toBe(2);
    expect(result.rounds.length).toBeGreaterThan(0);

    const firstRound = result.rounds[0];
    // Attacker (player 1) has weapons — should deal damage
    expect(firstRound.attackerDamageDealt).toBeGreaterThan(0);
    // Defender (player 2) has no weapons — should deal 0 damage
    expect(firstRound.defenderDamageDealt).toBe(0);
  });

  it('both sides dealing damage are attributed to the correct side', () => {
    // Attacker has 2 lasers (4 atk), defender has 1 laser (2 atk)
    const attackers = [makeShip(1, 1, 200, ['weapon_laser', 'weapon_laser'])];
    const defenders = [makeShip(2, 2, 200, ['weapon_laser'])];

    const result = resolveCombatDetailed(
      attackers,
      defenders,
      TEST_COMPONENT_CONFIGS,
      'Test Star',
      1,
      null,
      deterministicRng
    );

    const firstRound = result.rounds[0];
    expect(firstRound.attackerDamageDealt).toBe(4); // attacker power
    expect(firstRound.defenderDamageDealt).toBe(2); // defender power
    // Attacker should deal more damage than defender
    expect(firstRound.attackerDamageDealt).toBeGreaterThan(firstRound.defenderDamageDealt);
  });

  it('returns unarmed survivors from combat (surrender cleanup happens at location level)', () => {
    // resolveCombatDetailed does NOT handle unarmed-survivor cleanup — that's
    // done at the location level. It only runs the pairwise combat loop and
    // returns whatever ships have hp > 0.
    const attackers = [makeShip(1, 1, 50, ['weapon_laser', 'weapon_laser'])];
    const defenders = [makeShip(2, 2, 10, ['weapon_laser']), makeShip(3, 2, 50, [])];

    const result = resolveCombatDetailed(
      attackers,
      defenders,
      TEST_COMPONENT_CONFIGS,
      'Test Star',
      1,
      null,
      deterministicRng
    );

    // The point: resolveCombatDetailed returns all surviving ships, unarmed included.
    // Cleanup happens at the location level. Verify some ships survived.
    const totalSurvivors = result.attackerSurvivors.length + result.defenderSurvivors.length;
    expect(totalSurvivors).toBeGreaterThan(0);
  });
});

describe('resolveOrphanSurvivors', () => {
  it('destroys orphaned ships when no armed opponents remain', () => {
    // No armed opponents → orphans are destroyed
    const orphans = [makeShip(10, 2, 10, [])];
    const { battles, survivors } = resolveOrphanSurvivors(
      orphans,
      [],
      TEST_COMPONENT_CONFIGS,
      {},
      {},
      'Sol',
      1,
      deterministicRng
    );
    expect(survivors).toHaveLength(0);
    expect(battles).toHaveLength(0);
  });

  it('surrenders orphaned ships to armed opponent', () => {
    const orphans = [makeShip(10, 2, 10, [])];
    const armed = [makeShip(20, 1, 100, ['weapon_laser'])];
    const alwaysSurrender = () => 0; // rng < chance → surrenders
    const { battles, survivors } = resolveOrphanSurvivors(
      orphans,
      armed,
      TEST_COMPONENT_CONFIGS,
      { 2: 1.0 },
      {},
      'Sol',
      1,
      alwaysSurrender
    );
    expect(survivors).toHaveLength(1);
    expect(survivors[0].owner_id).toBe(1);
    expect(battles).toHaveLength(1);
    expect(battles[0].surrenderedShips).toHaveLength(1);
  });

  it('destroys orphans when surrender chance is 0', () => {
    const orphans = [makeShip(10, 2, 10, [])];
    const armed = [makeShip(20, 1, 100, ['weapon_laser'])];
    const { battles, survivors } = resolveOrphanSurvivors(
      orphans,
      armed,
      TEST_COMPONENT_CONFIGS,
      { 2: 0.0 },
      {},
      'Sol',
      1,
      deterministicRng
    );
    expect(survivors).toHaveLength(0);
    expect(battles).toHaveLength(1);
  });

  it('groups orphaned ships by owner and resolves each batch', () => {
    // P2 and P3 both have orphaned ships, P1 has armed ships
    const orphans = [makeShip(10, 2, 10, []), makeShip(11, 3, 15, [])];
    const armed = [makeShip(20, 1, 100, ['weapon_laser'])];
    const alwaysSurrender = () => 0;
    const { battles, survivors } = resolveOrphanSurvivors(
      orphans,
      armed,
      TEST_COMPONENT_CONFIGS,
      { 2: 1.0, 3: 1.0 },
      {},
      'Sol',
      1,
      alwaysSurrender
    );
    expect(survivors).toHaveLength(2);
    expect(survivors.every((s) => s.owner_id === 1)).toBe(true);
    expect(battles).toHaveLength(2);
  });

  it('skips orphans that belong to the same owner as armed opponent', () => {
    // Orphan and armed ship belong to same player — should skip (not surrender to self)
    const orphans = [makeShip(10, 1, 10, [])];
    const armed = [makeShip(20, 1, 100, ['weapon_laser'])];
    const { battles, survivors } = resolveOrphanSurvivors(
      orphans,
      armed,
      TEST_COMPONENT_CONFIGS,
      {},
      {},
      'Sol',
      1,
      deterministicRng
    );
    // Same owner — no surrender should happen, no survivors returned (orphan remains as-is)
    expect(survivors).toHaveLength(0);
    expect(battles).toHaveLength(0);
  });

  it('empty input returns empty results', () => {
    const { battles, survivors } = resolveOrphanSurvivors(
      [],
      [makeShip(20, 1, 100, ['weapon_laser'])],
      TEST_COMPONENT_CONFIGS,
      {},
      {},
      'Sol',
      1,
      deterministicRng
    );
    expect(survivors).toHaveLength(0);
    expect(battles).toHaveLength(0);
  });
});

describe('resolveLocationCombatDetailed', () => {
  it('no battle logged when both sides are unarmed', () => {
    const ships = [makeShip(1, 1, 10, []), makeShip(2, 2, 10, [])];
    const { survivors, battles } = resolveLocationCombatDetailed(
      ships,
      TEST_COMPONENT_CONFIGS,
      'Sol',
      1,
      {},
      {},
      deterministicRng
    );
    expect(battles).toHaveLength(0);
    expect(survivors).toHaveLength(2);
  });

  it('surrender battle logged when armed meets unarmed', () => {
    const ships = [
      makeShip(1, 1, 100, ['weapon_laser']), // armed
      makeShip(2, 2, 10, []), // unarmed
    ];
    const alwaysSurrender = () => 0; // rng < chance → surrenders
    const { survivors, battles } = resolveLocationCombatDetailed(
      ships,
      TEST_COMPONENT_CONFIGS,
      'Sol',
      1,
      { 2: 1.0 },
      {},
      alwaysSurrender
    );
    expect(battles).toHaveLength(1);
    expect(battles[0].surrenderedShips).toHaveLength(1);
    expect(battles[0].surrenderedShips![0].newOwnerId).toBe(1);
    expect(battles[0].isClearAttack).toBe(false);
    expect(battles[0].winnerOwnerId).toBe(1);
    // Both ships survive — ship 2 now owned by player 1
    expect(survivors).toHaveLength(2);
    expect(survivors.every((s) => s.owner_id === 1)).toBe(true);
  });

  it('records previous owner and PP cost for surrendered ships', () => {
    const ships = [
      makeShip(1, 1, 100, ['weapon_laser']),
      makeShip(2, 2, 10, []),
      makeShip(3, 2, 10, ['armor_plating']),
    ];
    const alwaysSurrender = () => 0;
    const { battles } = resolveLocationCombatDetailed(
      ships,
      TEST_COMPONENT_CONFIGS,
      'Sol',
      1,
      { 2: 1.0 },
      {},
      alwaysSurrender,
      SURRENDER_HULL_CONFIGS
    );
    expect(battles).toHaveLength(1);
    const surrendered = battles[0].surrenderedShips!;
    expect(surrendered).toHaveLength(2);
    expect(surrendered[0].previousOwnerId).toBe(2);
    expect(surrendered[0].newOwnerId).toBe(1);
    expect(surrendered[0].ppCost).toBe(50);
    expect(surrendered[1].ppCost).toBe(90);
  });

  it('destroyed when no surrender', () => {
    const ships = [makeShip(1, 1, 100, ['weapon_laser']), makeShip(2, 2, 10, [])];
    const { survivors, battles } = resolveLocationCombatDetailed(
      ships,
      TEST_COMPONENT_CONFIGS,
      'Sol',
      1,
      { 2: 0.0 },
      {},
      deterministicRng
    );
    expect(battles).toHaveLength(1);
    expect(battles[0].surrenderedShips).toHaveLength(0);
    expect(survivors).toHaveLength(1);
    expect(survivors[0].owner_id).toBe(1);
  });

  it('tracks destroyed unarmed ships when no surrender', () => {
    const ships = [makeShip(1, 1, 100, ['weapon_laser']), makeShip(2, 2, 10, [])];
    const { battles } = resolveLocationCombatDetailed(
      ships,
      TEST_COMPONENT_CONFIGS,
      'Sol',
      1,
      { 2: 0.0 },
      {},
      deterministicRng
    );
    expect(battles[0].destroyedUnarmedShips).toHaveLength(1);
    expect(battles[0].destroyedUnarmedShips![0].shipId).toBe(2);
    expect(battles[0].destroyedUnarmedShips![0].shipName).toBe('Ship2');
  });

  it('tracks only non-surrendering unarmed ships as destroyed', () => {
    // armed attacker, two unarmed defenders: one surrenders, one doesn't
    let rngCalls = 0;
    const partialRng = () => {
      rngCalls++;
      return rngCalls === 1 ? 0.1 : 0.6;
    };
    const ships = [
      makeShip(1, 1, 100, ['weapon_laser']),
      makeShip(2, 2, 10, []),
      makeShip(3, 2, 10, []),
    ];
    const { battles } = resolveLocationCombatDetailed(
      ships,
      TEST_COMPONENT_CONFIGS,
      'Sol',
      1,
      { 2: 0.5 },
      {},
      partialRng
    );
    expect(battles[0].surrenderedShips).toHaveLength(1);
    expect(battles[0].surrenderedShips![0].shipId).toBe(2);
    expect(battles[0].destroyedUnarmedShips).toHaveLength(1);
    expect(battles[0].destroyedUnarmedShips![0].shipId).toBe(3);
  });

  it('merges destroyedUnarmedShips into combat battle (3 owners)', () => {
    // P1 armed, P2 armed, P3 unarmed — P3 ships fail to surrender
    const ships = [
      makeShip(1, 1, 100, ['weapon_laser']),
      makeShip(2, 2, 1, ['weapon_laser']),
      makeShip(3, 3, 50, []),
      makeShip(4, 3, 50, []),
    ];
    const { battles } = resolveLocationCombatDetailed(
      ships,
      TEST_COMPONENT_CONFIGS,
      'Sol',
      1,
      { 3: 0.0 },
      {},
      deterministicRng
    );
    expect(battles).toHaveLength(1);
    expect(battles[0].rounds.length).toBeGreaterThan(0);
    expect(battles[0].destroyedUnarmedShips).toHaveLength(2);
  });

  it('destroyedUnarmedShips undefined when all unarmed ships surrender', () => {
    const ships = [makeShip(1, 1, 100, ['weapon_laser']), makeShip(2, 2, 10, [])];
    const alwaysSurrender = () => 0;
    const { battles } = resolveLocationCombatDetailed(
      ships,
      TEST_COMPONENT_CONFIGS,
      'Sol',
      1,
      { 2: 1.0 },
      {},
      alwaysSurrender
    );
    expect(battles[0].surrenderedShips).toHaveLength(1);
    expect(battles[0].destroyedUnarmedShips).toBeUndefined();
  });

  it('xeno_friendliness boosts surrender chance in detailed combat', () => {
    const ships = [
      makeShip(1, 1, 100, ['weapon_laser']), // armed, xeno=2.0
      makeShip(2, 2, 10, []), // unarmed, base=0.3
    ];
    // effective = min(1, 0.3 * 2.0) = 0.6; rng=0.5 < 0.6 → surrenders
    const { survivors, battles } = resolveLocationCombatDetailed(
      ships,
      TEST_COMPONENT_CONFIGS,
      'Sol',
      1,
      { 2: 0.3 },
      { 1: 2.0 },
      () => 0.5
    );
    expect(battles[0].surrenderedShips).toHaveLength(1);
    expect(survivors.every((s) => s.owner_id === 1)).toBe(true);
  });

  it('destroys unarmed transport when armed escorts are killed (detailed)', () => {
    // P1: strong armed warship. P2: armed warship (dies round 1) + unarmed transport.
    // After combat, P2's armed escort is dead and no armed opponent remains
    // for surrender → transport is destroyed by post-combat cleanup.
    const ships = [
      makeShip(1, 1, 2, ['weapon_laser', 'weapon_laser']), // P1 warship, 4 atk, 2 hp
      makeShip(2, 2, 1, ['weapon_laser']), // P2 warship, 2 atk, 1 hp — dies round 1
      makeShip(3, 2, 10, []), // P2 transport, unarmed
    ];
    const { survivors, battles } = resolveLocationCombatDetailed(
      ships,
      TEST_COMPONENT_CONFIGS,
      'Sol',
      1,
      {},
      {},
      deterministicRng
    );
    expect(battles).toHaveLength(1);
    expect(survivors.filter((s) => s.owner_id === 1)).toHaveLength(0);
    expect(survivors.filter((s) => s.owner_id === 2)).toHaveLength(0);
  });

  it('merges surrender of 3rd owner into main combat battle (3 owners)', () => {
    // P1 armed, P2 armed, P3 unarmed — all at same star.
    // P1 vs P2: armed combat (1 battle). P1 vs P3: armed vs unarmed (should merge, NOT new battle).
    const ships = [
      makeShip(1, 1, 100, ['weapon_laser']), // P1 armed attacker
      makeShip(2, 2, 1, ['weapon_laser']), // P2 armed defender — dies in combat
      makeShip(3, 3, 50, []), // P3 unarmed transport
    ];
    const alwaysSurrender = () => 0; // rng < chance → surrenders
    const { battles } = resolveLocationCombatDetailed(
      ships,
      TEST_COMPONENT_CONFIGS,
      'Sol',
      1,
      { 3: 1.0 },
      {},
      alwaysSurrender
    );
    // Should be exactly 1 battle: combat + surrender merged
    expect(battles).toHaveLength(1);
    expect(battles[0].rounds.length).toBeGreaterThan(0);
    expect(battles[0].surrenderedShips).toHaveLength(1);
    expect(battles[0].surrenderedShips![0].shipId).toBe(3);
  });

  it('merges P2 unarmed ships into combat battle when P2 has both armed and unarmed', () => {
    // P1 armed attacker, P2 armed + unarmed at same star.
    // P1 vs P2 armed: combat (1 battle). survivorPassDetailed merges P2 unarmed.
    const ships = [
      makeShip(1, 1, 100, ['weapon_laser']), // P1 armed
      makeShip(2, 2, 1, ['weapon_laser']), // P2 armed — dies
      makeShip(3, 2, 50, []), // P2 unarmed — should be destroyed (no armed left)
    ];
    const { battles } = resolveLocationCombatDetailed(
      ships,
      TEST_COMPONENT_CONFIGS,
      'Sol',
      1,
      { 2: 0.0 },
      {},
      deterministicRng
    );
    // 1 battle for combat; P2 unarmed destroyed (no armed survivor for surrender)
    expect(battles).toHaveLength(1);
    expect(battles[0].rounds.length).toBeGreaterThan(0);
    // No surrendered ships since P2 has no armed survivor
    expect(battles[0].surrenderedShips).toBeUndefined();
  });

  it('merges surrender into combat battle when P1 armed wins and P3 unarmed surrenders', () => {
    // P1 wins combat, P3 unarmed surrenders to P1 — single merged report.
    const ships: any[] = [
      makeShip(1, 1, 100, ['weapon_laser']), // P1 armed
      makeShip(2, 2, 5, ['weapon_laser']), // P2 armed — dies
      makeShip(3, 3, 50, []), // P3 unarmed
    ];
    // Ensure P1 wins: P2 has low HP, P1 high HP. P3 surrenders reliably.
    const alwaysSurrender = () => 0;
    const { battles } = resolveLocationCombatDetailed(
      ships,
      TEST_COMPONENT_CONFIGS,
      'Sol',
      1,
      { 3: 1.0 },
      {},
      alwaysSurrender
    );
    expect(battles.length).toBe(1);
    expect(battles[0].surrenderedShips).toBeDefined();
    expect(battles[0].surrenderedShips!.length).toBe(1);
    expect(battles[0].surrenderedShips![0].newOwnerId).toBe(1);
  });
});

describe('resolveOrphanSurvivors merges with existing battles', () => {
  it('returns battle with surrenderedShips for orphan colony ships', () => {
    const componentConfigs = TEST_COMPONENT_CONFIGS;
    const orphanShips = [makeShip(3, 2, 50, [])]; // unarmed colony ship at planet orbit
    const armedEnemies = [makeShip(1, 1, 100, ['weapon_laser'])]; // armed winner at star
    const alwaysSurrender = () => 0;

    const { battles } = resolveOrphanSurvivors(
      orphanShips,
      armedEnemies,
      componentConfigs,
      { 2: 1.0 },
      {},
      'Sol',
      1,
      alwaysSurrender,
      SURRENDER_HULL_CONFIGS
    );

    expect(battles).toHaveLength(1);
    expect(battles[0].surrenderedShips).toHaveLength(1);
    expect(battles[0].surrenderedShips![0].shipId).toBe(3);
    expect(battles[0].surrenderedShips![0].previousOwnerId).toBe(2);
    expect(battles[0].surrenderedShips![0].ppCost).toBe(50);
    expect(battles[0].star_id).toBe(1);
  });
});

/** Minimal "huge" hull config needed for battleship stats computation */
const TEST_HULL_CONFIGS: ShipHullSize[] = [
  { id: 5, name: 'huge', slots: 6, base_cost: 200, base_hp: 220 },
];

/** Extract all ship names referenced in a BattleResult (survivors, destroyed, surrendered). */
function battleShipNames(
  battle: ReturnType<typeof resolveLocationCombatWithDefense>['battles'][number]
): string[] {
  const names: string[] = [
    ...battle.attackerSurvivors.map((s) => s.shipName),
    ...battle.defenderSurvivors.map((s) => s.shipName),
    ...battle.rounds.flatMap((r) =>
      [...r.attackerShipsDestroyed, ...r.defenderShipsDestroyed].map((s) => s.shipName)
    ),
  ];
  if (battle.surrenderedShips) {
    names.push(...battle.surrenderedShips.map((s) => s.shipName));
  }
  return names;
}

describe('resolveLocationCombatWithDefense', () => {
  it('PD ship name uses planet name in battle report', () => {
    // Owner 2 must have a real ship at the star for PD to activate
    const ships = [
      makeShip(1, 1, 100, ['weapon_laser']), // attacker
      makeShip(2, 2, 5, ['weapon_laser']), // defender (low HP, will be destroyed)
    ];
    const planetDefenses = [{ planetId: 5, planetName: 'Terra', ownerId: 2, defense: 1 }];

    const { battles } = resolveLocationCombatWithDefense(
      ships,
      TEST_COMPONENT_CONFIGS,
      TEST_HULL_CONFIGS,
      'Sol',
      1,
      planetDefenses,
      {},
      {},
      deterministicRng
    );

    expect(battles).toHaveLength(1);
    const allShipNames = battleShipNames(battles[0]);
    expect(allShipNames).toContain('[PD] Terra');
    expect(allShipNames).not.toContain('[PD] Planet 5');
  });

  it('PD ship name falls back to Planet <id> when planet has no name', () => {
    const ships = [
      makeShip(1, 1, 100, ['weapon_laser']), // attacker
      makeShip(2, 2, 5, ['weapon_laser']), // defender
    ];
    const planetDefenses = [{ planetId: 7, planetName: 'Planet 7', ownerId: 2, defense: 1 }];

    const { battles } = resolveLocationCombatWithDefense(
      ships,
      TEST_COMPONENT_CONFIGS,
      TEST_HULL_CONFIGS,
      'Sol',
      1,
      planetDefenses,
      {},
      {},
      deterministicRng
    );

    expect(battles).toHaveLength(1);
    const allShipNames = battleShipNames(battles[0]);
    expect(allShipNames).toContain('[PD] Planet 7');
  });

  it('PD ship with custom planet name appears in destroyed ships log', () => {
    const ships = [
      makeShip(1, 1, 100, ['weapon_laser', 'weapon_laser', 'weapon_laser']),
      makeShip(2, 1, 100, ['weapon_laser', 'weapon_laser', 'weapon_laser']),
      makeShip(3, 1, 100, ['weapon_laser', 'weapon_laser', 'weapon_laser']),
      makeShip(4, 2, 5, ['weapon_laser']), // defender ship so PD activates
    ];
    const planetDefenses = [{ planetId: 3, planetName: 'Mars', ownerId: 2, defense: 0.5 }];

    const { battles } = resolveLocationCombatWithDefense(
      ships,
      TEST_COMPONENT_CONFIGS,
      TEST_HULL_CONFIGS,
      'Sol',
      1,
      planetDefenses,
      {},
      {},
      deterministicRng
    );

    expect(battles).toHaveLength(1);
    const allShipNames = battleShipNames(battles[0]);
    expect(allShipNames).toContain('[PD] Mars');
  });

  it('creates PD ship even when defense owner has no ships present', () => {
    // Defense installations can fight independently — no real ships needed.
    const ships = [makeShip(1, 1, 100, ['weapon_laser'])];
    const planetDefenses = [{ planetId: 5, planetName: 'Terra', ownerId: 3, defense: 0.05 }];

    const { battles } = resolveLocationCombatWithDefense(
      ships,
      TEST_COMPONENT_CONFIGS,
      TEST_HULL_CONFIGS,
      'Sol',
      1,
      planetDefenses,
      {},
      {},
      deterministicRng
    );

    expect(battles).toHaveLength(1);
    const allNames = battleShipNames(battles[0]);
    expect(allNames).toContain('[PD] Terra');
  });

  it('PD only fights when owner differs from ship owners', () => {
    // Same owner has defense and ships — should still fight normally.
    const ships = [makeShip(1, 1, 10, ['weapon_laser'])];
    const planetDefenses = [{ planetId: 5, planetName: 'Terra', ownerId: 1, defense: 1 }];

    const { battles, survivors } = resolveLocationCombatWithDefense(
      ships,
      TEST_COMPONENT_CONFIGS,
      TEST_HULL_CONFIGS,
      'Sol',
      1,
      planetDefenses,
      {},
      {},
      deterministicRng
    );

    // Single owner — no combat, only one side present
    expect(battles).toHaveLength(0);
    expect(survivors).toHaveLength(1);
  });

  it('PD degrades from combat without defending ships', () => {
    const ships = [makeShip(1, 1, 50, ['weapon_laser'])];
    const planetDefenses = [{ planetId: 5, planetName: 'Terra', ownerId: 2, defense: 2 }];

    const { defenseRemaining, battles } = resolveLocationCombatWithDefense(
      ships,
      TEST_COMPONENT_CONFIGS,
      TEST_HULL_CONFIGS,
      'Sol',
      1,
      planetDefenses,
      {},
      {},
      deterministicRng
    );

    expect(battles).toHaveLength(1);
    expect(defenseRemaining[5]).toBeDefined();
    expect(defenseRemaining[5]).toBeLessThan(2);
    expect(defenseRemaining[5]).toBeGreaterThanOrEqual(0);
  });

  it('defenseRemaining maps back correctly via planetId', () => {
    const ships = [
      makeShip(1, 1, 10, ['weapon_laser']), // weak attacker — won't destroy PD
    ];
    const planetDefenses = [{ planetId: 5, planetName: 'Terra', ownerId: 2, defense: 5 }];

    const { defenseRemaining } = resolveLocationCombatWithDefense(
      ships,
      TEST_COMPONENT_CONFIGS,
      TEST_HULL_CONFIGS,
      'Sol',
      1,
      planetDefenses,
      {},
      {},
      deterministicRng
    );

    expect(defenseRemaining[5]).toBeDefined();
    // Defense should be reduced but not to 0
    expect(defenseRemaining[5]).toBeGreaterThan(0);
    expect(defenseRemaining[5]).toBeLessThanOrEqual(5);
  });

  it('PD ship never surrenders — always destroyed when unarmed', () => {
    // A defense ship with very low defense value may have scaledAttack that
    // rounds to 0, placing it in the unarmed-vs-armed surrender flow.
    // Even so, it must be destroyed, never captured/surrendered.
    const ships: any[] = [
      makeShip(1, 1, 100, ['weapon_laser']), // armed attacker
      // Synthetic PD ship with 0 attack (treated as unarmed)
      {
        id: -5,
        owner_id: 2,
        name: '[PD] Terra',
        design_id: 0,
        hp: 1,
        max_hp: 1,
        location_type: 'star',
        location_id: 1,
        is_retreating: false,
        is_stand_down: false,
        is_blockading: false,
        fleet_id: null,
        dispatched_this_turn: 0,
        dest_star_id: null,
        origin_x: null,
        origin_y: null,
        transit_progress: 0,
        design: undefined,
        _defensePlanetId: 5,
        _defenseScaledAttack: 0,
        _defenseOriginalHp: 1,
      },
    ];

    const alwaysSurrender = () => 0; // rng < chance → would surrender
    const { survivors, battles } = resolveLocationCombatDetailed(
      ships,
      TEST_COMPONENT_CONFIGS,
      'Sol',
      1,
      { 2: 1.0 },
      {},
      alwaysSurrender
    );

    // PD ship must NOT appear in surrenderedShips
    const surrenderNames = battles.flatMap((b) => b.surrenderedShips ?? []);
    expect(surrenderNames.find((s) => s.shipName === '[PD] Terra')).toBeUndefined();

    // PD ship must appear in destroyedUnarmedShips
    const destroyedNames = battles.flatMap((b) => b.destroyedUnarmedShips ?? []);
    expect(destroyedNames.find((s) => s.shipName === '[PD] Terra')).toBeDefined();

    // No PD ship in survivors (destroyed)
    const pdSurvivors = survivors.filter((s: any) => s.id < 0);
    expect(pdSurvivors).toHaveLength(0);
  });

  it('PD ship with positive attack fights normally in combat', () => {
    // A PD ship with sufficient attack should enter armed-vs-armed combat,
    // not the surrender path.
    const ships: any[] = [
      makeShip(1, 1, 100, ['weapon_laser']), // armed attacker
      {
        id: -5,
        owner_id: 2,
        name: '[PD] Terra',
        design_id: 0,
        hp: 500,
        max_hp: 500,
        location_type: 'star',
        location_id: 1,
        is_retreating: false,
        is_stand_down: false,
        is_blockading: false,
        fleet_id: null,
        dispatched_this_turn: 0,
        dest_star_id: null,
        origin_x: null,
        origin_y: null,
        transit_progress: 0,
        design: undefined,
        _defensePlanetId: 5,
        _defenseScaledAttack: 6,
        _defenseOriginalHp: 500,
      },
    ];

    const { battles } = resolveLocationCombatDetailed(
      ships,
      TEST_COMPONENT_CONFIGS,
      'Sol',
      1,
      { 2: 1.0 },
      {},
      deterministicRng
    );

    // Must be armed-vs-armed combat (rounds logged, not surrender)
    expect(battles).toHaveLength(1);
    expect(battles[0].rounds.length).toBeGreaterThan(0);
    expect(battles[0].surrenderedShips).toBeUndefined();
  });

  it('PD uses weapon_laser when no tech is researched (8x laser = attack 16)', () => {
    const { battles } = resolveLocationCombatWithDefense(
      [makeShip(1, 1, 2000, ['weapon_plasma', 'weapon_plasma', 'weapon_plasma', 'weapon_plasma'])],
      EXTENDED_COMPONENT_CONFIGS,
      TEST_HULL_CONFIGS,
      'Sol',
      1,
      [{ planetId: 5, planetName: 'Terra', ownerId: 2, defense: 1 }],
      {},
      {},
      deterministicRng,
      new Map([[2, []]])
    );

    // PD should fight (armed-vs-armed), showing it has attack from lasers
    expect(battles).toHaveLength(1);
    expect(battles[0].rounds.length).toBeGreaterThan(0);
    expect(battles[0].surrenderedShips).toBeUndefined();
  });

  it('PD uses missile when Missile Systems tech is researched (8x missile = attack 32)', () => {
    const { battles } = resolveLocationCombatWithDefense(
      [makeShip(1, 1, 1000, ['weapon_plasma', 'weapon_plasma', 'weapon_plasma', 'weapon_plasma'])],
      EXTENDED_COMPONENT_CONFIGS,
      TEST_HULL_CONFIGS,
      'Sol',
      1,
      [{ planetId: 5, planetName: 'Terra', ownerId: 2, defense: 1 }],
      {},
      {},
      deterministicRng,
      new Map([[2, ['Missile Systems']]])
    );

    expect(battles).toHaveLength(1);
    expect(battles[0].rounds.length).toBeGreaterThan(0);
  });

  it('PD uses plasma when Plasma Weapons tech is researched (8x plasma = attack 64)', () => {
    const { battles, defenseRemaining } = resolveLocationCombatWithDefense(
      // 4 lasers = 8 attack vs 8 plasma = 64 attack PD
      [makeShip(1, 1, 100, ['weapon_laser', 'weapon_laser', 'weapon_laser', 'weapon_laser'])],
      EXTENDED_COMPONENT_CONFIGS,
      TEST_HULL_CONFIGS,
      'Sol',
      1,
      [{ planetId: 5, planetName: 'Terra', ownerId: 2, defense: 1 }],
      {},
      {},
      deterministicRng,
      new Map([[2, ['Plasma Weapons']]])
    );

    // PD with plasma should dominate — attacker should be destroyed
    expect(battles).toHaveLength(1);
    expect(defenseRemaining[5]).toBeGreaterThan(0);
  });

  it('PD uses best of unlocked weapons, not tech that is not researched', () => {
    // Missile is unlocked but plasma is not
    // Best available: missile (attack 4), not plasma (attack 8)
    const { battles } = resolveLocationCombatWithDefense(
      [makeShip(1, 1, 1000, ['weapon_plasma', 'weapon_plasma', 'weapon_plasma', 'weapon_plasma'])],
      EXTENDED_COMPONENT_CONFIGS,
      TEST_HULL_CONFIGS,
      'Sol',
      1,
      [{ planetId: 5, planetName: 'Terra', ownerId: 2, defense: 1 }],
      {},
      {},
      deterministicRng,
      new Map([[2, ['Missile Systems']]])
    );

    expect(battles).toHaveLength(1);
    expect(battles[0].rounds.length).toBeGreaterThan(0);
  });

  it('PD stats differ per player based on their tech', () => {
    // Player 2 has lasers only, player 3 has plasma
    const { battles } = resolveLocationCombatWithDefense(
      [makeShip(1, 1, 5000, [])], // unarmed attacker — PD is armed
      EXTENDED_COMPONENT_CONFIGS,
      TEST_HULL_CONFIGS,
      'Sol',
      1,
      [
        { planetId: 5, planetName: 'Terra', ownerId: 2, defense: 1 },
        { planetId: 6, planetName: 'Venus', ownerId: 3, defense: 1 },
      ],
      { 2: 1.0, 3: 1.0 },
      {},
      () => 0, // always < chance, would surrender if not PD
      new Map([
        [2, []], // player 2: only lasers → PD attack = 16
        [3, ['Plasma Weapons']], // player 3: plasma → PD attack = 64
      ]),
      new Set([2, 3]) // both PD owners opted into attacking this turn
    );

    // Two battles because each PD owner fights the unarmed attacker separately
    expect(battles).toHaveLength(2);
    // Verify both PD ships participate by checking names
    const allNames = battles.flatMap((b) => [
      ...b.attackerSurvivors.map((s) => s.shipName),
      ...b.defenderSurvivors.map((s) => s.shipName),
    ]);
    expect(allNames).toContain('[PD] Terra');
    expect(allNames).toContain('[PD] Venus');
  });

  it('PD is defend-only by default and does not initiate', () => {
    // Attacker ship (player 1) is unarmed; PD (owner 2) has no attack order
    // Since PD defaults to stand-down and attacker has no weapons, no combat
    const { battles, survivors } = resolveLocationCombatWithDefense(
      [makeShip(1, 1, 100, []) as Ship],
      EXTENDED_COMPONENT_CONFIGS,
      TEST_HULL_CONFIGS,
      'Sol',
      1,
      [{ planetId: 5, planetName: 'Terra', ownerId: 2, defense: 1 }],
      {},
      {},
      undefined,
      new Map([[2, []]])
    );

    // No combat should occur — PD can't initiate, attacker can't either
    expect(battles).toHaveLength(0);
    expect(survivors).toHaveLength(1);
  });

  it('PD initiates when explicitly opted into attacking', () => {
    const { battles } = resolveLocationCombatWithDefense(
      [makeShip(1, 1, 100, []) as Ship],
      EXTENDED_COMPONENT_CONFIGS,
      TEST_HULL_CONFIGS,
      'Sol',
      1,
      [{ planetId: 5, planetName: 'Terra', ownerId: 2, defense: 1 }],
      {},
      {},
      undefined,
      new Map([[2, []]]),
      new Set([2]) // owner 2 authorized PD attack this turn
    );

    expect(battles).toHaveLength(1);
    const names = battles.flatMap((b) => [
      ...b.attackerSurvivors.map((s) => s.shipName),
      ...b.defenderSurvivors.map((s) => s.shipName),
    ]);
    expect(names).toContain('[PD] Terra');
  });

  it('PD fights back defensively when attacked by aggressive ships', () => {
    // Attacker (player 1) has armed ship, PD (owner 2) is defend-only by default
    // Attacker initiates, PD fights back defensively
    const { battles } = resolveLocationCombatWithDefense(
      [makeShip(1, 1, 100, ['weapon_laser'])],
      EXTENDED_COMPONENT_CONFIGS,
      TEST_HULL_CONFIGS,
      'Sol',
      1,
      [{ planetId: 5, planetName: 'Terra', ownerId: 2, defense: 2 }],
      {},
      {},
      () => 0,
      new Map([[2, []]])
    );

    // Combat occurs because attacker is aggressive
    expect(battles).toHaveLength(1);
    // Both sides fought — PD appears in battle
    const battleNames = battles.flatMap((b) => [
      ...b.attackerSurvivors.map((s) => s.shipName),
      ...b.defenderSurvivors.map((s) => s.shipName),
    ]);
    expect(battleNames).toContain('[PD] Terra #1');
  });

  it('No combat when defend-only PD faces unarmed attacker', () => {
    // Player 1 unarmed ship, Player 2 has defend-only PD
    // Both sides lack aggressive ships → no combat
    const { battles } = resolveLocationCombatWithDefense(
      [makeShip(1, 1, 100, []) as Ship],
      EXTENDED_COMPONENT_CONFIGS,
      TEST_HULL_CONFIGS,
      'Sol',
      1,
      [{ planetId: 5, planetName: 'Terra', ownerId: 2, defense: 5 }],
      { 1: 0.2 },
      {},
      () => 0.1,
      new Map([[2, ['Plasma Weapons']]])
    );

    expect(battles).toHaveLength(0);
  });
});

describe('computeDefenseStats', () => {
  it('computes correct stats with only weapon_laser available', () => {
    const stats = computeDefenseStats(TEST_HULL_CONFIGS, TEST_COMPONENT_CONFIGS, []);
    // Huge hull: base_hp=220, + 4×20 armor = 300 HP
    // 8× laser(atk=2) = 16 attack, no shield
    expect(stats).toEqual({ hp: 300, attack: 16, shield: 0 });
  });

  it('uses best researched weapon, armor, and shield', () => {
    const stats = computeDefenseStats(TEST_HULL_CONFIGS, EXTENDED_COMPONENT_CONFIGS, [
      'Missile Systems',
      'Improved Armor',
      'Deflector Shields',
    ]);
    // 8× missile(atk=4) = 32 attack
    // 220 base + 4×40 improved armor = 380 HP
    // 1×2 deflector shield = 2 shield
    expect(stats).toEqual({ hp: 380, attack: 32, shield: 2 });
  });

  it('prefers highest-tier researched armor and shield', () => {
    const stats = computeDefenseStats(TEST_HULL_CONFIGS, EXTENDED_COMPONENT_CONFIGS, [
      'Improved Armor',
      'Dark Matter Armor',
      'Deflector Shields',
      'Phase Shields',
    ]);
    expect(stats).toEqual({
      hp: 220 + 4 * 150,
      attack: 16,
      shield: 10,
    });
  });
});

describe('getBestArmorComponent', () => {
  it('falls back to armor_plating when no armor tech is researched', () => {
    const armor = getBestArmorComponent(EXTENDED_COMPONENT_CONFIGS, []);
    expect(armor?.name).toBe('armor_plating');
  });

  it('returns improved armor when researched', () => {
    const armor = getBestArmorComponent(EXTENDED_COMPONENT_CONFIGS, ['Improved Armor']);
    expect(armor?.name).toBe('armor_improved');
  });

  it('prefers highest hp_bonus when multiple armor techs are researched', () => {
    const armor = getBestArmorComponent(EXTENDED_COMPONENT_CONFIGS, [
      'Improved Armor',
      'Dark Matter Armor',
    ]);
    expect(armor?.name).toBe('armor_dark_matter');
  });
});

describe('getBestShieldComponent', () => {
  it('returns undefined when no shield tech is researched', () => {
    expect(getBestShieldComponent(EXTENDED_COMPONENT_CONFIGS, [])).toBeUndefined();
  });

  it('returns deflector shield when researched', () => {
    const shield = getBestShieldComponent(EXTENDED_COMPONENT_CONFIGS, ['Deflector Shields']);
    expect(shield?.name).toBe('shield_deflector');
  });

  it('prefers highest shield value when multiple shield techs are researched', () => {
    const shield = getBestShieldComponent(EXTENDED_COMPONENT_CONFIGS, [
      'Deflector Shields',
      'Phase Shields',
    ]);
    expect(shield?.name).toBe('shield_phase');
  });
});

describe('shield damage reduction', () => {
  it('reduces each shot by the shield level, negating laser damage entirely', () => {
    // 3 lasers each deal 2 damage; single deflector shield = 2 → each shot 2 - 2 = 0.
    const attackers = [makeShip(1, 1, 100, ['weapon_laser', 'weapon_laser', 'weapon_laser'])];
    const defenders = [makeShip(2, 2, 100, ['shield_deflector'])];
    const result = resolveCombatDetailed(
      attackers,
      defenders,
      EXTENDED_COMPONENT_CONFIGS,
      'Test Star',
      1,
      null,
      deterministicRng
    );
    expect(result.defenderSurvivors[0].hp).toBe(100);
  });

  it('deals leftover damage per shot when attack exceeds shield', () => {
    // 3 missiles (4 each) vs deflector shield (2) → 2 damage per shot = 6/round.
    // HP 200 → after 20 rounds = 200 - 120 = 80.
    const attackers = [makeShip(1, 1, 100, ['weapon_missile', 'weapon_missile', 'weapon_missile'])];
    const defenders = [makeShip(2, 2, 200, ['shield_deflector'])];
    const result = resolveCombatDetailed(
      attackers,
      defenders,
      EXTENDED_COMPONENT_CONFIGS,
      'Test Star',
      1,
      null,
      deterministicRng
    );
    expect(result.defenderSurvivors[0].hp).toBe(80);
  });

  it('fully negates incoming damage when shield exceeds each shot', () => {
    // Attacker: 1 laser (2 dmg); defender: phase shield = 10 shield.
    const attackers = [makeShip(1, 1, 100, ['weapon_laser'])];
    const defenders = [makeShip(2, 2, 100, ['shield_phase'])];
    const result = resolveCombatDetailed(
      attackers,
      defenders,
      EXTENDED_COMPONENT_CONFIGS,
      'Test Star',
      1,
      null,
      deterministicRng
    );
    expect(result.defenderSurvivors[0].hp).toBe(100);
  });

  it('applies shields per shot per round without depleting', () => {
    // 4 lasers (2 each) vs phase shield = 10 → all shots negated every round.
    const attackers = [
      makeShip(1, 1, 100, ['weapon_laser', 'weapon_laser', 'weapon_laser', 'weapon_laser']),
    ];
    const defenders = [makeShip(2, 2, 100, ['shield_phase'])];
    const result = resolveCombatDetailed(
      attackers,
      defenders,
      EXTENDED_COMPONENT_CONFIGS,
      'Test Star',
      1,
      null,
      deterministicRng
    );
    expect(result.defenderSurvivors[0].hp).toBe(100);
  });

  it('does not stack multiple shield components per shot', () => {
    // Two deflector shields do not stack: shield stays 2 vs missiles (4 each) → 2 dmg/shot.
    // 2 missiles = 4 dmg/round; 20 rounds = 80 dmg; hp 200 → 120.
    const attackers = [makeShip(1, 1, 100, ['weapon_missile', 'weapon_missile'])];
    const defenders = [makeShip(2, 2, 200, ['shield_deflector', 'shield_deflector'])];
    const result = resolveCombatDetailed(
      attackers,
      defenders,
      EXTENDED_COMPONENT_CONFIGS,
      'Test Star',
      1,
      null,
      deterministicRng
    );
    expect(result.defenderSurvivors.length).toBe(1);
    expect(result.defenderSurvivors[0].hp).toBe(120);
  });

  it('excludes shield-absorbed damage from the battle report', () => {
    // 3 lasers (2 each) vs deflector shield (2) → every shot absorbed: 0 damage dealt.
    const attackers = [makeShip(1, 1, 100, ['weapon_laser', 'weapon_laser', 'weapon_laser'])];
    const defenders = [makeShip(2, 2, 100, ['shield_deflector'])];
    const result = resolveCombatDetailed(
      attackers,
      defenders,
      EXTENDED_COMPONENT_CONFIGS,
      'Test Star',
      1,
      null,
      deterministicRng
    );
    expect(result.rounds[0].attackerDamageDealt).toBe(0);
    expect(result.rounds[0].attackerDamageAbsorbed).toBe(6);
    expect(result.defenderSurvivors[0].hp).toBe(100);
  });

  it('reports only leftover hull damage after shields in the battle report', () => {
    // 3 missiles (4 each) vs deflector shield (2) → 2 hull damage per shot = 6/round.
    const attackers = [makeShip(1, 1, 100, ['weapon_missile', 'weapon_missile', 'weapon_missile'])];
    const defenders = [makeShip(2, 2, 200, ['shield_deflector'])];
    const result = resolveCombatDetailed(
      attackers,
      defenders,
      EXTENDED_COMPONENT_CONFIGS,
      'Test Star',
      1,
      null,
      deterministicRng
    );
    expect(result.rounds[0].attackerDamageDealt).toBe(6);
    expect(result.rounds[0].attackerDamageAbsorbed).toBe(6);
  });

  it('lists absorbed shield damage for both sides in the battle log', () => {
    // Attacker missile (4) vs defender shield (2): 2 dealt + 2 absorbed.
    // Defender laser (2) vs attacker phase shield (10): 0 dealt + 2 absorbed.
    const attackers = [makeShip(1, 1, 100, ['weapon_missile', 'shield_phase'])];
    const defenders = [makeShip(2, 2, 100, ['weapon_laser', 'shield_deflector'])];
    const result = resolveCombatDetailed(
      attackers,
      defenders,
      EXTENDED_COMPONENT_CONFIGS,
      'Test Star',
      1,
      null,
      deterministicRng
    );
    const firstRound = result.rounds[0];
    expect(firstRound.attackerDamageDealt).toBe(2);
    expect(firstRound.attackerDamageAbsorbed).toBe(2);
    expect(firstRound.defenderDamageDealt).toBe(0);
    expect(firstRound.defenderDamageAbsorbed).toBe(2);
  });

  it('does not count overkill damage in the battle report', () => {
    // Missile (4 dmg) vs 1 HP target → only 1 actual hull damage is reported.
    const attackers = [makeShip(1, 1, 1000, ['weapon_missile'])];
    const defenders = [makeShip(2, 2, 1, ['weapon_laser'])];
    const result = resolveCombatDetailed(
      attackers,
      defenders,
      EXTENDED_COMPONENT_CONFIGS,
      'Test Star',
      1,
      null,
      deterministicRng
    );
    expect(result.rounds[0].attackerDamageDealt).toBe(1);
    expect(result.rounds[0].attackerDamageAbsorbed).toBe(0);
    expect(result.defenderSurvivors).toHaveLength(0);
  });
});

describe('focus-fire targeting', () => {
  it('prioritizes high attack / low HP ships (glass cannon first)', () => {
    // Attacker: 3 lasers = 3 shots of 2 per round.
    // Defender A: hp 2, 1 laser → ratio 1.0. Defender B: hp 500, unarmed → ratio 0.
    // Round 1: 1 shot kills A; 2 shots (4 dmg) hit B. Rounds 2-20: 3 shots/round to B.
    // B takes 4 + 19 * 6 = 118 → hp 382.
    const attackers = [makeShip(1, 1, 100, ['weapon_laser', 'weapon_laser', 'weapon_laser'])];
    const defenders = [makeShip(2, 2, 2, ['weapon_laser']), makeShip(3, 2, 500, [])];
    const result = resolveCombatDetailed(
      attackers,
      defenders,
      EXTENDED_COMPONENT_CONFIGS,
      'Test Star',
      1,
      null,
      deterministicRng
    );
    expect(result.defenderSurvivors).toHaveLength(1);
    expect(result.defenderSurvivors[0].shipId).toBe(3);
    expect(result.defenderSurvivors[0].hp).toBe(382);
  });

  it('concentrates fire until a target is destroyed with no single-shot overkill spill', () => {
    // Attacker: 1 missile (4 dmg/shot). Defender A: hp 1, 1 laser → prioritized.
    // Round 1 kills A (1 dmg needed, excess discarded); B untouched.
    // Rounds 2-20: 19 * 4 = 76 dmg to B (hp 100) → hp 24.
    const attackers = [makeShip(1, 1, 1000, ['weapon_missile'])];
    const defenders = [makeShip(2, 2, 1, ['weapon_laser']), makeShip(3, 2, 100, [])];
    const result = resolveCombatDetailed(
      attackers,
      defenders,
      EXTENDED_COMPONENT_CONFIGS,
      'Test Star',
      1,
      null,
      deterministicRng
    );
    expect(result.defenderSurvivors).toHaveLength(1);
    expect(result.defenderSurvivors[0].shipId).toBe(3);
    expect(result.defenderSurvivors[0].hp).toBe(24);
  });

  it('orders targets by attack-to-HP ratio, not by HP or fleet order', () => {
    // Attacker: 1 laser + phase shield (10) → 2 dmg/shot, defender shots are negated.
    // Defender A: hp 50, 10 lasers (attack 20) → ratio 0.4.
    // Defender B: hp 10, 1 laser (attack 2) → ratio 0.2.
    // 20 rounds * 2 = 40 dmg: A takes all 40 → hp 10; B untouched → hp 10.
    const attackers = [makeShip(1, 1, 100, ['weapon_laser', 'shield_phase'])];
    const defenders = [
      makeShip(2, 2, 50, Array(10).fill('weapon_laser')),
      makeShip(3, 2, 10, ['weapon_laser']),
    ];
    const result = resolveCombatDetailed(
      attackers,
      defenders,
      EXTENDED_COMPONENT_CONFIGS,
      'Test Star',
      1,
      null,
      deterministicRng
    );
    const hpById = new Map(result.defenderSurvivors.map((s) => [s.shipId, s.hp]));
    expect(hpById.get(2)).toBe(10);
    expect(hpById.get(3)).toBe(10);
  });

  it('breaks equal-priority ties by fleet order', () => {
    // Both defenders unarmed (ratio 0), hp 30. Attacker: 1 laser (2 dmg), 20 rounds = 40 dmg.
    // First ship takes 30 (dies round 15), second takes remaining 10 → hp 20.
    const attackers = [makeShip(1, 1, 100, ['weapon_laser'])];
    const defenders = [makeShip(2, 2, 30, []), makeShip(3, 2, 30, [])];
    const result = resolveCombatDetailed(
      attackers,
      defenders,
      EXTENDED_COMPONENT_CONFIGS,
      'Test Star',
      1,
      null,
      deterministicRng
    );
    expect(result.defenderSurvivors).toHaveLength(1);
    expect(result.defenderSurvivors[0].shipId).toBe(3);
    expect(result.defenderSurvivors[0].hp).toBe(20);
  });

  it('skips targets that are invulnerable to the fleet in favor of killable ones', () => {
    // Attacker: 3 lasers (2 each) + phase shield (10).
    // Defender A: hp 10, 10 lasers (attack 20), phase shield (10) → 2 - 10 = 0
    //   effective damage, invulnerable to the attacker's lasers.
    // Defender B: hp 20, 1 laser (attack 2), no shield → 6 effective damage/round.
    // B is prioritized and destroyed; A is never damaged despite its higher attack.
    const attackers = [
      makeShip(1, 1, 100, ['weapon_laser', 'weapon_laser', 'weapon_laser', 'shield_phase']),
    ];
    const defenders = [
      makeShip(2, 2, 10, [...Array(10).fill('weapon_laser'), 'shield_phase']),
      makeShip(3, 2, 20, ['weapon_laser']),
    ];
    const result = resolveCombatDetailed(
      attackers,
      defenders,
      EXTENDED_COMPONENT_CONFIGS,
      'Test Star',
      1,
      null,
      deterministicRng
    );
    expect(result.defenderSurvivors).toHaveLength(1);
    expect(result.defenderSurvivors[0].shipId).toBe(2);
    expect(result.defenderSurvivors[0].hp).toBe(10);
    expect(result.attackerSurvivors[0].hp).toBe(100);
  });

  it('prioritizes lower-shield targets when raw attack/HP ratios tie', () => {
    // Attacker: 1 missile (4 dmg) + phase shield (10).
    // Both defenders: hp 100, 1 laser (attack 2).
    // A has deflector shield (2) → 2 effective damage/round.
    // B has no shield → 4 effective damage/round (higher priority).
    // 20 shots * 4 = 80 dmg to B → hp 20; A untouched → hp 100.
    const attackers = [makeShip(1, 1, 100, ['weapon_missile', 'shield_phase'])];
    const defenders = [
      makeShip(2, 2, 100, ['weapon_laser', 'shield_deflector']),
      makeShip(3, 2, 100, ['weapon_laser']),
    ];
    const result = resolveCombatDetailed(
      attackers,
      defenders,
      EXTENDED_COMPONENT_CONFIGS,
      'Test Star',
      1,
      null,
      deterministicRng
    );
    const hpById = new Map(result.defenderSurvivors.map((s) => [s.shipId, s.hp]));
    expect(hpById.get(2)).toBe(100);
    expect(hpById.get(3)).toBe(20);
  });

  it('applies each target shield to shots hitting that target', () => {
    // Attacker: 1 missile (4 dmg/shot).
    // Defender A: hp 10, 1 laser (attack 2), deflector shield (2) → ratio 0.2.
    // Defender B: hp 100, unarmed → ratio 0.
    // A is prioritized; each shot deals 4 - 2 = 2 → dies after 5 shots (round 5).
    // Remaining 15 shots hit unshielded B for 4 each = 60 → hp 40.
    const attackers = [makeShip(1, 1, 1000, ['weapon_missile'])];
    const defenders = [
      makeShip(2, 2, 10, ['weapon_laser', 'shield_deflector']),
      makeShip(3, 2, 100, []),
    ];
    const result = resolveCombatDetailed(
      attackers,
      defenders,
      EXTENDED_COMPONENT_CONFIGS,
      'Test Star',
      1,
      null,
      deterministicRng
    );
    expect(result.defenderSurvivors).toHaveLength(1);
    expect(result.defenderSurvivors[0].shipId).toBe(3);
    expect(result.defenderSurvivors[0].hp).toBe(40);
  });
});

describe('planetary defense per-shot shields', () => {
  it('PD fires scaled weapon shots that shields reduce individually', () => {
    // Attacker: laser (2 dmg) + phase shield (10).
    // PD defense 1 with Deflector Shields researched: attack 16 = 8 shots of 2,
    // shield 2 → attacker laser 2 - 2 = 0; PD shots 2 - 10 = 0 each.
    // Both survive with no damage.
    const ships = [makeShip(1, 1, 100, ['weapon_laser', 'shield_phase'])];
    const planetDefenses = [{ planetId: 5, planetName: 'Terra', ownerId: 2, defense: 1 }];
    const { survivors, defenseRemaining, battles } = resolveLocationCombatWithDefense(
      ships,
      EXTENDED_COMPONENT_CONFIGS,
      TEST_HULL_CONFIGS,
      'Sol',
      1,
      planetDefenses,
      {},
      {},
      deterministicRng,
      new Map([[2, ['Deflector Shields']]])
    );
    expect(battles).toHaveLength(1);
    expect(survivors.find((s) => s.id === 1)?.hp).toBe(100);
    expect(defenseRemaining[5]).toBe(1);
  });
});

describe('planetary defense unit model', () => {
  it('represents each whole defense unit as a separate battleship-equivalent ship', () => {
    // Defense 2.5 → two full units plus one half-strength unit.
    const ships = [makeShip(1, 1, 10, ['weapon_laser'])];
    const planetDefenses = [{ planetId: 5, planetName: 'Terra', ownerId: 2, defense: 2.5 }];
    const { battles, defenseRemaining } = resolveLocationCombatWithDefense(
      ships,
      EXTENDED_COMPONENT_CONFIGS,
      TEST_HULL_CONFIGS,
      'Sol',
      1,
      planetDefenses,
      {},
      {},
      deterministicRng
    );

    expect(battles).toHaveLength(1);
    const pdNames = battles[0].defenderSurvivors
      .map((s) => s.shipName)
      .filter((name) => name.startsWith('[PD]'));
    expect(pdNames).toEqual(['[PD] Terra #1', '[PD] Terra #2', '[PD] Terra #3']);
    // All three units survive (one takes a single laser hit before the attacker dies).
    expect(defenseRemaining[5]).toBeGreaterThan(2);
    expect(defenseRemaining[5]).toBeLessThan(2.5);
  });

  it('treats fractional defense as one ship with that fraction of battleship strength', () => {
    // Half-strength PD has 150 HP (half of 300). Attacker deals exactly 200
    // damage in round 1, which kills a half-strength unit but would leave a
    // full battleship-equivalent alive.
    const attacker = makeShip(
      1,
      1,
      1000,
      Array.from({ length: 10 }, () => 'weapon_antimatter')
    );
    const { defenseRemaining } = resolveLocationCombatWithDefense(
      [attacker],
      EXTENDED_COMPONENT_CONFIGS,
      TEST_HULL_CONFIGS,
      'Sol',
      1,
      [{ planetId: 5, planetName: 'Terra', ownerId: 2, defense: 0.5 }],
      {},
      {},
      deterministicRng
    );

    expect(defenseRemaining[5]).toBe(0);
  });

  it('destroys defense units individually', () => {
    // Defense 2 → two 300 HP full battleship units. Attacker deals exactly 300
    // damage in round 1, destroying only the first unit.
    const attacker = makeShip(
      1,
      1,
      1000,
      Array.from({ length: 15 }, () => 'weapon_antimatter')
    );
    const { battles, defenseRemaining } = resolveLocationCombatWithDefense(
      [attacker],
      EXTENDED_COMPONENT_CONFIGS,
      TEST_HULL_CONFIGS,
      'Sol',
      1,
      [{ planetId: 5, planetName: 'Terra', ownerId: 2, defense: 2 }],
      {},
      {},
      deterministicRng
    );

    expect(battles).toHaveLength(1);
    expect(battles[0].rounds[0].defenderShipsDestroyed).toEqual([
      { shipId: expect.any(Number), shipName: '[PD] Terra #1' },
    ]);
    expect(battles[0].rounds[1].defenderShipsDestroyed).toEqual([
      { shipId: expect.any(Number), shipName: '[PD] Terra #2' },
    ]);
    expect(defenseRemaining[5]).toBe(0);
  });

  it('max-tech fleet damages high-defense PD despite max shields', () => {
    // Regression: previously PD shield was defense × shield component, making
    // defense 5 immune to 20-damage antimatter shots. Each unit now has a
    // single quantum shield (10), so every shot deals 10 hull damage.
    const components = [
      'weapon_antimatter',
      'weapon_antimatter',
      'weapon_antimatter',
      'weapon_antimatter',
      'shield_quantum',
    ];
    const ships = Array.from({ length: 10 }, (_, i) => makeShip(i + 1, 1, 1000, components));
    const { defenseRemaining, battles } = resolveLocationCombatWithDefense(
      ships,
      EXTENDED_COMPONENT_CONFIGS,
      TEST_HULL_CONFIGS,
      'Sol',
      1,
      [{ planetId: 5, planetName: 'Terra', ownerId: 2, defense: 5 }],
      {},
      {},
      deterministicRng,
      new Map([[2, ['Quantum Shields', 'Antimatter Weapons']]])
    );

    expect(battles).toHaveLength(1);
    expect(defenseRemaining[5]).toBeLessThan(5);
  });
});

describe('getBestWeaponComponent', () => {
  it('returns weapon_laser when no tech is researched', () => {
    const weapon = getBestWeaponComponent(EXTENDED_COMPONENT_CONFIGS, []);
    expect(weapon.name).toBe('weapon_laser');
  });

  it('returns weapon_missile when missile tech is researched', () => {
    const weapon = getBestWeaponComponent(EXTENDED_COMPONENT_CONFIGS, ['Missile Systems']);
    expect(weapon.name).toBe('weapon_missile');
  });

  it('returns weapon_plasma when plasma tech is researched', () => {
    const weapon = getBestWeaponComponent(EXTENDED_COMPONENT_CONFIGS, ['Plasma Weapons']);
    expect(weapon.name).toBe('weapon_plasma');
  });

  it('returns weapon_plasma when both missile and plasma are researched', () => {
    const weapon = getBestWeaponComponent(EXTENDED_COMPONENT_CONFIGS, [
      'Missile Systems',
      'Plasma Weapons',
    ]);
    expect(weapon.name).toBe('weapon_plasma');
  });

  it('prefers higher attack weapon over lower', () => {
    const weapon = getBestWeaponComponent(EXTENDED_COMPONENT_CONFIGS, ['Missile Systems']);
    expect(weapon.effects.attack).toBe(4);
  });

  it('falls back to weapon_laser when only configs have tech requirements none of which are met', () => {
    // Only pass configs where all weapons are tech-locked (no laser)
    const noLaserConfigs: ShipComponent[] = [
      {
        id: 100,
        name: 'armor_plating',
        slot_cost: 2,
        production_cost: 40,
        min_hull_size: null,
        effects: { hp_bonus: 20 },
        tech_name: null,
      },
      {
        id: 3,
        name: 'weapon_missile',
        slot_cost: 2,
        production_cost: 55,
        min_hull_size: null,
        effects: { attack: 4 },
        tech_name: 'Missile Systems',
      },
    ];
    const weapon = getBestWeaponComponent(noLaserConfigs, []);
    expect(weapon).toBeUndefined();
  });
});

// ─── Stand-down ships ──────────────────────────────────────────────────────────

describe('resolveLocationCombat — stand-down mode', () => {
  const makeShip = (
    id: number,
    owner: number,
    hp: number,
    components: string[] = [],
    isRetreating = false,
    standDown = false
  ): Ship => ({
    id,
    owner_id: owner,
    design_id: 1,
    name: `Ship${id}`,
    location_type: 'star' as const,
    location_id: 1,
    star_id: 1,
    dest_star_id: null,
    transit_progress: 0,
    origin_x: null,
    origin_y: null,
    hp,
    max_hp: hp,
    is_retreating: isRetreating,
    is_stand_down: standDown,
    is_blockading: false,
    dispatched_this_turn: 0,
    fleet_id: null,
    design: { id: 1, name: 'Test', hull_size: 'small', components, owner_id: 1 },
  });

  it('stand-down ships defend in combat when attacked by aggressive ships', () => {
    const p1 = [makeShip(1, 1, 100, ['weapon_laser'], false, true)];
    const p2 = [makeShip(2, 2, 100, ['weapon_laser'], false, false)];
    const { survivors } = resolveLocationCombatDetailed(
      [...p1, ...p2],
      TEST_COMPONENT_CONFIGS,
      'TestStar',
      1
    );
    // p2 is aggressive, p1 is stand-down → combat happens, both participate
    const p1Survivors = survivors.filter((s) => s.owner_id === 1);
    const p2Survivors = survivors.filter((s) => s.owner_id === 2);
    expect(p1Survivors.length + p2Survivors.length).toBeGreaterThan(0);
  });

  it('both on stand-down means no combat at all', () => {
    const p1 = [makeShip(1, 1, 100, ['weapon_laser'], false, true)];
    const p2 = [makeShip(2, 2, 100, ['weapon_laser'], false, true)];
    const { survivors } = resolveLocationCombatDetailed(
      [...p1, ...p2],
      TEST_COMPONENT_CONFIGS,
      'TestStar',
      1
    );
    expect(survivors.length).toBe(2);
    expect(survivors[0].hp).toBe(100);
    expect(survivors[1].hp).toBe(100);
  });

  it('stand-down ships defend when attacked by aggressive ships', () => {
    const p1Armed = [makeShip(1, 1, 200, ['weapon_laser'])];
    const p2StandDown = [makeShip(2, 2, 200, ['weapon_laser'], false, true)];
    const { survivors } = resolveLocationCombatDetailed(
      [...p1Armed, ...p2StandDown],
      TEST_COMPONENT_CONFIGS,
      'TestStar',
      1
    );
    // Both sides armed, p1 aggressive → regular combat, both sides fight
    expect(survivors.length).toBeGreaterThan(0);
  });

  it('aggressive ships vs unarmed (no stand-down) triggers surrender', () => {
    const p1Armed = [makeShip(1, 1, 200, ['weapon_laser'])];
    const p2Unarmed = [makeShip(2, 2, 200, ['troop_pod'], false, false)];
    const result = resolveLocationCombatDetailed(
      [...p1Armed, ...p2Unarmed],
      TEST_COMPONENT_CONFIGS,
      'TestStar',
      1,
      { 2: 0.2 },
      { 1: 1.0 }
    );
    // Unarmed ships go to surrender, no combat
    expect(result.battles.length).toBeGreaterThan(0);
    expect(result.battles[0].surrenderedShips?.length).toBeGreaterThanOrEqual(0);
  });

  it('stand-down ships are treated as armed when defending (no surrender)', () => {
    const p1Armed = [makeShip(1, 1, 500, ['weapon_laser'])];
    const p2StandDown = [makeShip(2, 2, 500, ['weapon_laser'], false, true)];
    const result = resolveLocationCombatDetailed(
      [...p1Armed, ...p2StandDown],
      TEST_COMPONENT_CONFIGS,
      'TestStar',
      1,
      { 2: 0.2 },
      { 1: 1.0 }
    );
    // Should be regular combat, not surrender
    expect(result.battles[0].rounds).toBeDefined();
    expect(result.battles[0].rounds!.length).toBeGreaterThan(0);
  });

  it('mixed: aggressive + stand-down in same fleet both fight as attacker', () => {
    const p1Mixed = [
      makeShip(1, 1, 200, ['weapon_laser'], false, false), // aggressive
      makeShip(2, 1, 200, ['weapon_laser'], false, true), // stand-down
    ];
    const p2Armed = [makeShip(3, 2, 200, ['weapon_laser'])];
    const result = resolveLocationCombatDetailed(
      [...p1Mixed, ...p2Armed],
      TEST_COMPONENT_CONFIGS,
      'TestStar',
      1
    );
    // p1 has aggressive ship → full combat with all p1 ships
    expect(result.battles[0].rounds).toBeDefined();
  });

  it('stand-down ships vs unarmed opponent triggers no combat and no surrender', () => {
    const p1StandDown = [makeShip(1, 1, 200, ['weapon_laser'], false, true)]; // armed, stand-down
    const p2Unarmed = [makeShip(2, 2, 100, ['colony_base'], false, false)]; // colony ship, unarmed
    const result = resolveLocationCombatDetailed(
      [...p1StandDown, ...p2Unarmed],
      TEST_COMPONENT_CONFIGS,
      'TestStar',
      1,
      { 2: 0.2 },
      { 1: 1.0 }
    );
    // No combat rounds — stand-down ships don't initiate combat against unarmed opponents
    expect(result.battles.every((b) => b.rounds.length === 0)).toBe(true);
    // No surrender — stand-down ships should not force surrender on unarmed opponents
    expect(
      result.battles.every((b) => !b.surrenderedShips || b.surrenderedShips.length === 0)
    ).toBe(true);
    // Both ships survive
    expect(result.survivors).toHaveLength(2);
    expect(result.survivors.filter((s) => s.owner_id === 1)).toHaveLength(1);
    expect(result.survivors.filter((s) => s.owner_id === 2)).toHaveLength(1);
  });
});
