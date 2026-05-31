/**
 * Unit tests for ship combat resolution.
 */

import { describe, it, expect } from 'vitest';
import { resolveCombat, resolveLocationCombat, resolveCombatDetailed } from '../shipCombat.js';
import type { Ship, ShipDesign, ShipComponent } from '../../types/ship.js';

function makeDesign(components: string[] = []): ShipDesign {
  return { id: 1, name: 'Test', hull_size: 'small', components, owner_id: 1 };
}

function makeShip(id: number, owner: number, hp: number, components: string[] = [], isRetreating = false): Ship {
  return {
    id,
    owner_id: owner,
    design_id: 1,
    name: `Ship${id}`,
    location_type: 'star',
    location_id: 1,
    dest_star_id: null,
    transit_progress: 0,
    hp,
    max_hp: hp,
    is_retreating: isRetreating, is_blockading: false,
    dispatched_this_turn: 0,
    fleet_id: null,
    design: makeDesign(components),
  };
}

/** Minimal component configs for tests — matches schema.sql seed data */
const TEST_COMPONENT_CONFIGS: ShipComponent[] = [
  { id: 1, name: 'weapon_laser',  slot_cost: 2, production_cost: 40, min_hull_size: null, effects: { attack: 2 }, tech_id: null },
  { id: 2, name: 'armor_plating', slot_cost: 2, production_cost: 40, min_hull_size: null, effects: { hp_bonus: 20 }, tech_id: null },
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
});

describe('resolveCombatDetailed', () => {
  it('combat log labels attacker damage and defender damage correctly', () => {
    // Attacker has weapons, defender does not — attacker should deal damage, defender should deal 0
    const attackers = [makeShip(1, 1, 100, ['weapon_laser', 'weapon_laser'])]; // 4 attack
    const defenders = [makeShip(2, 2, 100, [])]; // 0 attack

    const result = resolveCombatDetailed(
      attackers, defenders, TEST_COMPONENT_CONFIGS,
      'Test Star', 1, null, deterministicRng,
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
      attackers, defenders, TEST_COMPONENT_CONFIGS,
      'Test Star', 1, null, deterministicRng,
    );

    const firstRound = result.rounds[0];
    expect(firstRound.attackerDamageDealt).toBe(4); // attacker power
    expect(firstRound.defenderDamageDealt).toBe(2); // defender power
    // Attacker should deal more damage than defender
    expect(firstRound.attackerDamageDealt).toBeGreaterThan(firstRound.defenderDamageDealt);
  });
});

describe('resolveLocationCombat', () => {
  it('no combat when all ships have the same owner', () => {
    const ships = [
      makeShip(1, 1, 10, ['weapon_laser']),
      makeShip(2, 1, 10, ['weapon_laser']),
    ];
    const result = resolveLocationCombat(ships, TEST_COMPONENT_CONFIGS, deterministicRng);
    expect(result).toHaveLength(2);
  });

  it('resolves combat between two owners', () => {
    const ships = [
      makeShip(1, 1, 5, []), // player 1, no weapons, dies to any damage
      makeShip(2, 2, 100, ['weapon_laser', 'weapon_laser']), // player 2, strong
    ];
    const result = resolveLocationCombat(ships, TEST_COMPONENT_CONFIGS, deterministicRng);
    // Player 1's ship should be destroyed; player 2's should survive
    const p2Ships = result.filter((s) => s.owner_id === 2);
    expect(p2Ships).toHaveLength(1);
  });
});
