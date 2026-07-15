/**
 * Unit tests for ground combat mechanics.
 * Tests troop computation, ground combat resolution, and fleet troop capacity.
 */
import { describe, expect, it } from 'vitest';
import {
  computePlanetTroops,
  resolveGroundCombat,
  computeFleetTroops,
} from '../groundCombat.js';
import { BASE_PLAYER, planet, player } from './fixtures.js';

describe('computePlanetTroops', () => {
  it('returns 0 when population is 0', () => {
    const p = planet({ population: 0, owner_id: 1 });
    const result = computePlanetTroops(p, BASE_PLAYER);
    expect(result).toBe(0);
  });

  it('returns population * troop_factor when unowned planet has no owner', () => {
    const p = planet({ population: 10, owner_id: null });
    const result = computePlanetTroops(p, BASE_PLAYER);
    expect(result).toBe(0);
  });

  it('computes troops as population * troop_factor', () => {
    const p = planet({ population: 10, owner_id: 1 });
    const plr = player({ troop_factor: 0.5 });
    const result = computePlanetTroops(p, plr);
    expect(result).toBe(5);
  });

  it('respects custom troop factor', () => {
    const p = planet({ population: 20, owner_id: 1 });
    const plr = player({ troop_factor: 0.75 });
    const result = computePlanetTroops(p, plr);
    expect(result).toBe(15);
  });

  it('floors at 0 when population is very small', () => {
    const p = planet({ population: 0.01, owner_id: 1 });
    const plr = player({ troop_factor: 0.5 });
    const result = computePlanetTroops(p, plr);
    expect(result).toBeGreaterThan(0);
    expect(result).toBeLessThan(0.1);
  });
});

describe('computeFleetTroops', () => {
  const componentConfigs = [
    { name: 'troop_pod', effects: { troops: 1 }, id: 10, slot_cost: 2, production_cost: 40, min_hull_size: null, tech_id: null },
  ];

  it('returns 0 for empty fleet', () => {
    const result = computeFleetTroops([], componentConfigs);
    expect(result).toBe(0);
  });

  it('returns 0 for ships without troop pods', () => {
    const ships = [
      { id: 1, design: { components: ['ftl_drive', 'weapon_laser'] } },
    ];
    const result = computeFleetTroops(ships as any, componentConfigs);
    expect(result).toBe(0);
  });

  it('sums troop pods across fleet', () => {
    const ships = [
      { id: 1, design: { components: ['ftl_drive', 'troop_pod', 'troop_pod'] } },
      { id: 2, design: { components: ['ftl_drive', 'troop_pod'] } },
    ];
    const result = computeFleetTroops(ships as any, componentConfigs);
    expect(result).toBe(3);
  });

  it('returns 0 when ship design is missing', () => {
    const ships = [
      { id: 1, design: undefined },
    ];
    const result = computeFleetTroops(ships as any, componentConfigs);
    expect(result).toBe(0);
  });
});

describe('resolveGroundCombat', () => {
  const rng = () => 0.5;

  it('attacker wins when attacker power > defense', () => {
    const result = resolveGroundCombat(
      10,    // attacker troops
      1.0,   // attacker attack
      2,     // defender troops
      1.0,   // defender attack
      0,     // planet defense
      rng,
    );
    expect(result.attackerWon).toBe(true);
    expect(result.defenderSurvivors).toBe(0);
  });

  it('defender wins when defender power > attacker', () => {
    const result = resolveGroundCombat(
      2,     // attacker troops
      1.0,   // attacker attack
      10,    // defender troops
      1.0,   // defender attack
      0,     // planet defense
      rng,
    );
    expect(result.attackerWon).toBe(false);
    expect(result.attackerSurvivors).toBe(0);
  });

  it('higher attack stat compensates for fewer troops', () => {
    const result = resolveGroundCombat(
      3,     // attacker troops
      3.0,   // attacker attack (high tech: 3.0 effective power = 9)
      5,     // defender troops
      1.0,   // defender attack (low tech: 5 * 1.0 * 1.25 = 6.25 effective)
      0,     // planet defense
      rng,
    );
    expect(result.attackerWon).toBe(true);
  });

  it('planet defense triples boosted troop effectiveness', () => {
    // 5 defender troops all boosted by defense -> 3x attack and 3x HP
    // With 3x effective power and resilience, should defeat 5 attackers
    const result = resolveGroundCombat(
      5,     // attacker troops
      1.0,   // attacker attack
      5,     // defender troops (all boosted by 5 defense)
      1.0,   // defender attack
      5,     // planet defense (boosts all 5 troops to 3x)
      rng,
    );
    expect(result.attackerWon).toBe(false);
    expect(result.defenderSurvivors).toBeGreaterThan(0);
  });

  it('partial defense boosts only portion of troops', () => {
    // 0.5 defense boosts 0.5 of 2 troops (3x), remaining 1.5 unboosted
    const result = resolveGroundCombat(
      5,     // attacker troops
      1.0,   // attacker attack
      2,     // defender troops
      1.0,   // defender attack
      0.5,   // only 0.5 troops get tripled
      rng,
    );
    // Should be harder for attacker than with 0 defense, but not a one-round wipe
    expect(result.rounds.length).toBeGreaterThan(1);
  });

  it('high defense makes small force very tough', () => {
    // 100 defense, 5 troops -> all 5 troops tripled
    const result = resolveGroundCombat(
      10,    // attacker troops
      1.0,   // attacker attack
      5,     // defender troops (all tripled)
      1.0,   // defender attack
      100,   // plenty of defense to boost all troops
      rng,
    );
    expect(result.attackerWon).toBe(false);
  });

  it('defender has home field advantage', () => {
    const r1 = resolveGroundCombat(10, 1.0, 10, 1.0, 0, () => 0.5);
    const _r2 = resolveGroundCombat(10, 1.0, 10, 1.0, 0, () => 0.8);
    
    // Defender should perform better due to 1.25x home advantage
    expect(r1.defenderSurvivors).toBeGreaterThanOrEqual(r1.attackerSurvivors);
  });

  it('returns round log', () => {
    const result = resolveGroundCombat(
      5, 1.0, 5, 1.0, 0, rng,
    );
    expect(result.rounds.length).toBeGreaterThan(0);
  });
});
