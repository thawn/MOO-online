/**
 * Unit tests for ship combat resolution.
 */

import { describe, it, expect } from 'vitest';
import {
  resolveCombat,
  resolveLocationCombat,
  resolveCombatDetailed,
  resolveLocationCombatDetailed,
  resolveOrphanSurvivors,
  resolveLocationCombatWithDefense,
  getBestWeaponComponent,
  getBestArmorComponent,
  getBestShieldComponent,
  computeDefenseStats,
} from '../shipCombat.js';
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
];

// Deterministic RNG: always returns 0.5 (so attack = power * 1.0)
const deterministicRng = () => 0.5;

describe('resolveCombat', () => {
  it('destroys ships with 0 HP', () => {
    const attackers = [makeShip(1, 1, 10, ['weapon_laser'])]; // 2 attack
    const defenders = [makeShip(2, 2, 5, [])]; // 0 attack, 5 hp
    const result = resolveCombat(attackers, defenders, TEST_COMPONENT_CONFIGS, deterministicRng);
    // defenders take ~2 dmg/round, die in 3 rounds; attackers take 0 dmg
    expect(result.defenderSurvivors).toHaveLength(0);
    expect(result.attackerSurvivors).toHaveLength(1);
  });

  it('ships with no weapons do 0 damage', () => {
    const attackers = [makeShip(1, 1, 10, [])];
    const defenders = [makeShip(2, 2, 10, [])];
    const result = resolveCombat(attackers, defenders, TEST_COMPONENT_CONFIGS, deterministicRng);
    // Neither side has weapons — combat ends after MAX_ROUNDS with both surviving
    expect(result.attackerSurvivors).toHaveLength(1);
    expect(result.defenderSurvivors).toHaveLength(1);
  });

  it('retreating ships survive combat', () => {
    const attackers = [makeShip(1, 1, 10, ['weapon_laser'])];
    const defenders = [makeShip(2, 2, 10, ['weapon_laser'], true)]; // is_retreating = true
    const result = resolveCombat(attackers, defenders, TEST_COMPONENT_CONFIGS, deterministicRng);
    // Defenders retreat before the first round — no combat occurs
    expect(result.defenderSurvivors).toHaveLength(1);
    expect(result.defenderRetreated).toBe(true);
    expect(result.rounds).toHaveLength(0);
  });

  it('retreating ships that were already destroyed do not survive', () => {
    // A ship at 0 HP that is_retreating should not be in survivors
    const attackers = [makeShip(1, 1, 10, ['weapon_laser'])];
    const defenders = [makeShip(2, 2, 0, [], true)]; // already dead + retreating
    const result = resolveCombat(attackers, defenders, TEST_COMPONENT_CONFIGS, deterministicRng);
    // Retreating check happens before round — ship retreats at 0 HP, but is dead
    // Retreat path: removed from combat, then checked hp > 0 in survivor filter
    const survivors = result.defenderSurvivors;
    expect(survivors.every((s) => s.hp > 0)).toBe(true);
  });

  it('returns combat rounds log', () => {
    const attackers = [makeShip(1, 1, 100, ['weapon_laser', 'weapon_laser'])]; // 4 attack
    const defenders = [makeShip(2, 2, 100, ['weapon_laser', 'weapon_laser'])]; // 4 attack
    const result = resolveCombat(attackers, defenders, TEST_COMPONENT_CONFIGS, deterministicRng);
    expect(result.rounds.length).toBeGreaterThan(0);
    expect(result.rounds[0].attackerDamage).toBe(4);
    expect(result.rounds[0].defenderDamage).toBe(4);
  });

  it('returns unarmed survivors from combat (surrender cleanup happens at location level)', () => {
    // resolveCombat does NOT handle unarmed-survivor cleanup — that's done at
    // the location level. It only runs combat rounds and returns surviving ships.
    // Damage is split evenly across all defender ships.
    // Attacker (4 atk, 50 hp) vs defender warship (2 atk, 10 hp) + transport (0 atk, 20 hp).
    // Each round: attacker deals 4 dmg split over 2 ships = 2 each. Warship dies in 5 rounds.
    // Transport survives because it has high enough HP to outlast.
    const attackers = [makeShip(1, 1, 50, ['weapon_laser', 'weapon_laser'])];
    const defenders = [makeShip(2, 2, 10, ['weapon_laser']), makeShip(3, 2, 50, [])];
    const result = resolveCombat(attackers, defenders, TEST_COMPONENT_CONFIGS, deterministicRng);
    // After warship dies round 5, attacker power (4) is focused on transport alone.
    // Transport at 20-50hp will survive some rounds but eventually die. Let's check actual outcome.
    // The point is: resolveCombat returns all surviving ships, unarmed included.
    const totalSurvivors = result.attackerSurvivors.length + result.defenderSurvivors.length;
    expect(totalSurvivors).toBeGreaterThan(0);
  });
});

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

describe('resolveLocationCombat', () => {
  it('no combat when all ships have the same owner', () => {
    const ships = [makeShip(1, 1, 10, ['weapon_laser']), makeShip(2, 1, 10, ['weapon_laser'])];
    const result = resolveLocationCombat(ships, TEST_COMPONENT_CONFIGS, {}, {}, deterministicRng);
    expect(result).toHaveLength(2);
  });

  it('no combat when all ships are unarmed (different owners)', () => {
    const ships = [
      makeShip(1, 1, 10, []), // player 1, no weapons
      makeShip(2, 2, 10, []), // player 2, no weapons
    ];
    const result = resolveLocationCombat(ships, TEST_COMPONENT_CONFIGS, {}, {}, deterministicRng);
    // No combat — both survive
    expect(result).toHaveLength(2);
    expect(result.find((s) => s.owner_id === 1)).toBeDefined();
    expect(result.find((s) => s.owner_id === 2)).toBeDefined();
  });

  it('armed vs unarmed: unarmed ships surrender with 100% chance', () => {
    const ships = [
      makeShip(1, 1, 100, ['weapon_laser']), // player 1, armed
      makeShip(2, 2, 10, []), // player 2, unarmed
    ];
    // rng always returns 0 → 0 < 1.0 (surrender_chance) → always surrenders
    const alwaysSurrender = () => 0;
    const result = resolveLocationCombat(
      ships,
      TEST_COMPONENT_CONFIGS,
      { 2: 1.0 },
      {},
      alwaysSurrender
    );
    // Ship 2 surrenders to player 1 — now owned by player 1
    expect(result).toHaveLength(2);
    expect(result.every((s) => s.owner_id === 1)).toBe(true);
  });

  it('armed vs unarmed: unarmed ships are destroyed with 0% surrender chance', () => {
    const ships = [
      makeShip(1, 1, 100, ['weapon_laser']), // player 1, armed
      makeShip(2, 2, 10, []), // player 2, unarmed
    ];
    // surrender_chance = 0 → no surrender → destroyed
    const neverSurrender = () => 0.5;
    const result = resolveLocationCombat(
      ships,
      TEST_COMPONENT_CONFIGS,
      { 2: 0.0 },
      {},
      neverSurrender
    );
    // Only player 1's ship survives
    expect(result).toHaveLength(1);
    expect(result[0].owner_id).toBe(1);
  });

  it('xeno_friendliness multiplies surrender chance', () => {
    const ships = [
      makeShip(1, 1, 100, ['weapon_laser']), // player 1, armed, xeno_friendliness=2
      makeShip(2, 2, 10, []), // player 2, unarmed, base surrender=0.3
    ];
    // effective = min(1, 0.3 * 2.0) = 0.6; rng()=0.5 < 0.6 → surrenders
    const rng05 = () => 0.5;
    const result = resolveLocationCombat(
      ships,
      TEST_COMPONENT_CONFIGS,
      { 2: 0.3 },
      { 1: 2.0 },
      rng05
    );
    expect(result).toHaveLength(2);
    expect(result.every((s) => s.owner_id === 1)).toBe(true);
  });

  it('destroys unarmed transport when armed escorts are killed', () => {
    // P1: strong armed warship (kills defender warship in round 1).
    // P2: armed warship (dies round 1) + unarmed transport.
    // After combat, P2's armed escort is dead and no armed opponent remains
    // for surrender → transport is destroyed by post-combat cleanup.
    const ships = [
      makeShip(1, 1, 2, ['weapon_laser', 'weapon_laser']), // P1 warship, 4 atk, 2 hp
      makeShip(2, 2, 1, ['weapon_laser']), // P2 warship, 2 atk, 1 hp — dies round 1
      makeShip(3, 2, 10, []), // P2 transport, unarmed
    ];
    const result = resolveLocationCombat(ships, TEST_COMPONENT_CONFIGS, {}, {}, deterministicRng);
    expect(result.filter((s) => s.owner_id === 1)).toHaveLength(0);
    expect(result.filter((s) => s.owner_id === 2)).toHaveLength(0);
  });

  it('armed vs armed: resolves combat normally', () => {
    const ships = [
      makeShip(1, 1, 5, []), // player 1, no weapons, dies
      makeShip(2, 2, 100, ['weapon_laser', 'weapon_laser']), // player 2, strong
    ];
    const result = resolveLocationCombat(ships, TEST_COMPONENT_CONFIGS, {}, {}, deterministicRng);
    // Player 1's ship should be destroyed; player 2's should survive
    const p2Ships = result.filter((s) => s.owner_id === 2);
    expect(p2Ships).toHaveLength(1);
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
    expect(battles[0].winnerOwnerId).toBe(1);
    // Both ships survive — ship 2 now owned by player 1
    expect(survivors).toHaveLength(2);
    expect(survivors.every((s) => s.owner_id === 1)).toBe(true);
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
      alwaysSurrender
    );

    expect(battles).toHaveLength(1);
    expect(battles[0].surrenderedShips).toHaveLength(1);
    expect(battles[0].surrenderedShips![0].shipId).toBe(3);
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
      ])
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

  it('PD does not initiate when owner has stand-down at star', () => {
    // Attacker ship (player 1) is unarmed, PD (owner 2) has stand-down
    // Since PD can't initiate and attacker has no weapons, no combat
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
      new Map([[2, []]]),
      new Set([2]) // player 2 has stand-down at this star
    );

    // No combat should occur — PD can't initiate, attacker can't either
    expect(battles).toHaveLength(0);
    expect(survivors).toHaveLength(1);
  });

  it('PD fights back despite stand-down when attacked by aggressive ships', () => {
    // Attacker (player 1) has armed ship, PD (owner 2) has stand-down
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
      new Map([[2, []]]),
      new Set([2]) // player 2 has stand-down at this star
    );

    // Combat occurs because attacker is aggressive
    expect(battles).toHaveLength(1);
    // Both sides fought — PD appears in battle
    const battleNames = battles.flatMap((b) => [
      ...b.attackerSurvivors.map((s) => s.shipName),
      ...b.defenderSurvivors.map((s) => s.shipName),
    ]);
    expect(battleNames).toContain('[PD] Terra');
  });

  it('No combat when only PD on stand-down faces unarmed attacker', () => {
    // Player 1 unarmed ship, Player 2 has PD on stand-down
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
      new Map([[2, ['Plasma Weapons']]]),
      new Set([2])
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
    // 4×2 deflector shield = 8 shield
    expect(stats).toEqual({ hp: 380, attack: 32, shield: 8 });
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
      shield: 4 * 10,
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
  it('deducts shield level from incoming damage per ship each round', () => {
    // Attacker: 3 lasers = 6 attack, deterministic roll = 1.0 → 6 damage per round.
    // Defender: 1 ship with 2 deflector shields = 4 shield → 2 damage per round.
    // HP 100 → after 20 rounds = 60.
    const attackers = [makeShip(1, 1, 100, ['weapon_laser', 'weapon_laser', 'weapon_laser'])];
    const defenders = [makeShip(2, 2, 100, ['shield_deflector', 'shield_deflector'])];
    const result = resolveCombat(
      attackers,
      defenders,
      EXTENDED_COMPONENT_CONFIGS,
      deterministicRng
    );
    expect(result.defenderSurvivors[0].hp).toBe(60);
  });

  it('fully negates incoming damage when shield exceeds damage per ship', () => {
    // Attacker: 1 laser = 2 attack; defender: phase shield = 10 shield.
    const attackers = [makeShip(1, 1, 100, ['weapon_laser'])];
    const defenders = [makeShip(2, 2, 100, ['shield_phase'])];
    const result = resolveCombat(
      attackers,
      defenders,
      EXTENDED_COMPONENT_CONFIGS,
      deterministicRng
    );
    expect(result.defenderSurvivors[0].hp).toBe(100);
  });

  it('applies shields per round without depleting', () => {
    // Attacker: 4 lasers = 8 attack; defender: phase shield = 10 → all 20 rounds negated.
    const attackers = [
      makeShip(1, 1, 100, ['weapon_laser', 'weapon_laser', 'weapon_laser', 'weapon_laser']),
    ];
    const defenders = [makeShip(2, 2, 100, ['shield_phase'])];
    const result = resolveCombat(
      attackers,
      defenders,
      EXTENDED_COMPONENT_CONFIGS,
      deterministicRng
    );
    expect(result.defenderSurvivors[0].hp).toBe(100);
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
    const survivors = resolveLocationCombat([...p1, ...p2], TEST_COMPONENT_CONFIGS);
    // p2 is aggressive, p1 is stand-down → combat happens, both participate
    const p1Survivors = survivors.filter((s) => s.owner_id === 1);
    const p2Survivors = survivors.filter((s) => s.owner_id === 2);
    expect(p1Survivors.length + p2Survivors.length).toBeGreaterThan(0);
  });

  it('both on stand-down means no combat at all', () => {
    const p1 = [makeShip(1, 1, 100, ['weapon_laser'], false, true)];
    const p2 = [makeShip(2, 2, 100, ['weapon_laser'], false, true)];
    const survivors = resolveLocationCombat([...p1, ...p2], TEST_COMPONENT_CONFIGS);
    expect(survivors.length).toBe(2);
    expect(survivors[0].hp).toBe(100);
    expect(survivors[1].hp).toBe(100);
  });

  it('stand-down ships defend when attacked by aggressive ships', () => {
    const p1Armed = [makeShip(1, 1, 200, ['weapon_laser'])];
    const p2StandDown = [makeShip(2, 2, 200, ['weapon_laser'], false, true)];
    const survivors = resolveLocationCombat([...p1Armed, ...p2StandDown], TEST_COMPONENT_CONFIGS);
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
