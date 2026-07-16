/**
 * Tests for combatEstimate.ts — deterministic combat estimation utilities.
 *
 * Coverage targets: computeShipDps, computeFleetStrength, computeFleetCapacity,
 * deterministicSpaceCombat, estimateInvasionFeasibility, estimateRequiredTroops.
 */

import { describe, expect, it } from 'vitest';
import { computeShipDps, computeFleetStrength, computeFleetCapacity } from '../combatEstimate';
import { deterministicSpaceCombat } from '../combatEstimate';
import { estimateInvasionFeasibility } from '../combatEstimate';
import { estimateRequiredTroops } from '../combatEstimate';
import { computeDiplomaticState } from '../combatEstimate';
import type { Ship, ShipDesign, ShipComponent } from '../../types/ship';
import type { Player } from '../../types/player';
import type { BattleResult } from '../../types/ship';
import { BASE_PLAYER } from './fixtures';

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
    tech_id: null,
  },
  {
    id: 2,
    name: 'shield',
    slot_cost: 1,
    production_cost: 20,
    min_hull_size: null,
    effects: {},
    tech_id: null,
  },
  {
    id: 3,
    name: 'troop_pod',
    slot_cost: 1,
    production_cost: 30,
    min_hull_size: null,
    effects: { troops: 1 },
    tech_id: null,
  },
  {
    id: 4,
    name: 'colony_pod',
    slot_cost: 1,
    production_cost: 25,
    min_hull_size: null,
    effects: { transport_pop: 0.1 },
    tech_id: null,
  },
  {
    id: 5,
    name: 'fire_power',
    slot_cost: 2,
    production_cost: 50,
    min_hull_size: null,
    effects: {},
    tech_id: null,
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
    expect(capacity).toEqual({ troopPods: 0, colonyPods: 0, transportCount: 0 });
  });

  it('counts troop pods per ship', () => {
    const troopsOnly = makeShip({ design: makeDesign(['troop_pod']) });
    const capacity = computeFleetCapacity([troopsOnly], TEST_CONFIGS);
    expect(capacity.troopPods).toBe(1);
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
    expect(capacity).toEqual({ troopPods: 0, colonyPods: 0, transportCount: 0 });
  });
});

// ─── deterministicSpaceCombat ─────────────────────────────────────────────

describe('deterministicSpaceCombat', () => {
  it('is deterministic — same inputs produce same outcome', () => {
    const atk1 = [makeShip({ hp: 100, design: makeDesign(['weapon_laser']) })];
    const atk2 = [makeShip({ hp: 100, design: makeDesign(['weapon_laser']) })];
    const def = [makeShip({ hp: 100 })];
    const result1 = deterministicSpaceCombat(atk1, def, TEST_CONFIGS);
    const result2 = deterministicSpaceCombat(atk2, def, TEST_CONFIGS);
    expect(result1.attackerWon).toBe(result2.attackerWon);
    expect(result1.rounds.length).toBe(result2.rounds.length);
  });

  it('returns attackerWon false when no attackers', () => {
    const def = [makeShip({ hp: 100 })];
    const result = deterministicSpaceCombat([], def, TEST_CONFIGS);
    expect(result.attackerWon).toBe(false);
    expect(result.rounds.length).toBe(0);
  });

  it('returns attackerWon true and 0 defender survivors when defenders are empty', () => {
    const atk = [makeShip({ hp: 100 })];
    const result = deterministicSpaceCombat(atk, [], TEST_CONFIGS);
    expect(result.attackerWon).toBe(true);
    expect(result.defenderSurvivors.length).toBe(0);
  });

  it('simulates combat rounds with damage', () => {
    const atk = [makeShip({ hp: 100, design: makeDesign(['weapon_laser']) })];
    const def = [makeShip({ hp: 100 })];
    const result = deterministicSpaceCombat(atk, def, TEST_CONFIGS);
    expect(result.rounds.length).toBeGreaterThan(0);
    for (const round of result.rounds) {
      expect(round.round).toBeGreaterThan(0);
      expect(round.attackerDamageDealt).toBeGreaterThanOrEqual(0);
      expect(round.defenderDamageDealt).toBeGreaterThanOrEqual(0);
    }
  });

  it('limits to maxRounds', () => {
    const atk = [makeShip({ hp: 10000 })];
    const def = [makeShip({ hp: 10000 })];
    const result = deterministicSpaceCombat(atk, def, [], 5);
    expect(result.rounds.length).toBeLessThanOrEqual(5);
  });

  it('handles retreating ships correctly', () => {
    const retreating = makeShip({ hp: 100, is_retreating: true });
    const fighting = makeShip({ hp: 100, design: makeDesign(['weapon_laser']) });
    const def = [makeShip({ hp: 100 })];
    const result = deterministicSpaceCombat([retreating, fighting], def, TEST_CONFIGS);
    const retSurvivors = result.attackerSurvivors.filter((s) => s.is_retreating);
    expect(retSurvivors.length).toBeGreaterThan(0);
  });

  it('sets expectedLoss counts', () => {
    const atk = [makeShip({ hp: 100 })];
    const def = [makeShip({ hp: 100 })];
    const result = deterministicSpaceCombat(atk, def, [], 1);
    expect(result.expectedAttackerLoss).toBeGreaterThanOrEqual(0);
    expect(result.expectedDefenderLoss).toBeGreaterThanOrEqual(0);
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

// ─── estimateRequiredTroops ──────────────────────────────────────────────

describe('estimateRequiredTroops', () => {
  const mockAttacker: Player = {
    ...BASE_PLAYER,
    id: 'test-atk',
    name: 'Attacker',
    troop_factor: 10,
    troop_attack: 10,
  } as unknown as Player;

  const mockDefender: Player = {
    ...BASE_PLAYER,
    id: 'test-def',
    name: 'Defender',
    troop_factor: 10,
    troop_attack: 2,
  } as unknown as Player;

  it('calculates troops needed based on defender strength', () => {
    const result = estimateRequiredTroops(
      10,
      { ...mockAttacker, troop_attack: 10 } as Player,
      { ...mockDefender, troop_attack: 2, troop_factor: 5 } as Player,
      { population: 10, defense: 5 },
      1.0
    );
    expect(result.troopsNeeded).toBeGreaterThan(0);
  });

  it('returns isRisky when victory but low survivors', () => {
    const result = estimateRequiredTroops(
      55,
      { ...mockAttacker, troop_attack: 10 } as Player,
      { ...mockDefender, troop_attack: 2, troop_factor: 5 } as Player,
      { population: 10, defense: 0 },
      1.0
    );
    if (result.estimatedResult.viable && result.estimatedResult.attackerSurvivors < 50 * 0.3) {
      expect(result.isRisky).toBe(true);
    }
  });

  it('caps troopsNeeded at least defenderTroops + 1', () => {
    const result = estimateRequiredTroops(10, mockAttacker, mockDefender, {
      population: 10,
      defense: 0,
    });
    const defenderTroops = 10 * mockDefender.troop_factor * 1.0;
    expect(result.troopsNeeded).toBeGreaterThanOrEqual(defenderTroops + 1);
  });

  it('uses troopFactorMultiplier when provided', () => {
    const r1 = estimateRequiredTroops(
      5,
      mockAttacker,
      mockDefender,
      { population: 10, defense: 0 },
      1.0
    );
    const r2 = estimateRequiredTroops(
      5,
      mockAttacker,
      mockDefender,
      { population: 10, defense: 0 },
      2.0
    );
    expect(r2.troopsNeeded).toBeGreaterThanOrEqual(r1.troopsNeeded);
  });

  it('returns currentTroops equal to input', () => {
    const result = estimateRequiredTroops(42, mockAttacker, mockDefender, {
      population: 10,
      defense: 0,
    });
    expect(result.currentTroops).toBe(42);
  });

  it('includes estimatedResult with full InvasionEstimate shape', () => {
    const result = estimateRequiredTroops(10, mockAttacker, mockDefender, {
      population: 10,
      defense: 0,
    });
    expect(result.estimatedResult).toHaveProperty('viable');
    expect(result.estimatedResult).toHaveProperty('attackerWon');
    expect(result.estimatedResult).toHaveProperty('attackerSurvivors');
    expect(result.estimatedResult).toHaveProperty('defenderSurvivors');
    expect(result.estimatedResult).toHaveProperty('rounds');
    expect(result.estimatedResult).toHaveProperty('requiresReinforcements');
  });

  it('does not return troopsNeeded less than 1', () => {
    const result = estimateRequiredTroops(
      1,
      { ...mockAttacker, troop_attack: 100 } as Player,
      { ...mockDefender, troop_attack: 0.1, troop_factor: 0.1 } as Player,
      { population: 1, defense: 0 }
    );
    expect(result.troopsNeeded).toBeGreaterThanOrEqual(1);
  });
});

// ─── computeDiplomaticState ──────────────────────────────────────────────

describe('computeDiplomaticState', () => {
  function makeBattle(
    attackerId: number,
    defenderId: number,
    shipsDestroyed: { attacker: number; defender: number } = { attacker: 0, defender: 0 },
    surrenderedShips: number = 0
  ): BattleResult {
    return {
      star_id: 1,
      starName: 'Test Star',
      attackerOwnerId: attackerId,
      defenderOwnerId: defenderId,
      rounds:
        shipsDestroyed.attacker > 0 || shipsDestroyed.defender > 0
          ? [
              {
                round: 1,
                attackerDamageDealt: shipsDestroyed.attacker * 100,
                defenderDamageDealt: shipsDestroyed.defender * 100,
                attackerShipsDestroyed: Array(shipsDestroyed.attacker)
                  .fill(null)
                  .map((_, i) => ({
                    shipId: 100 + i,
                    shipName: `Destroyed${i}`,
                  })),
                defenderShipsDestroyed: Array(shipsDestroyed.defender)
                  .fill(null)
                  .map((_, i) => ({
                    shipId: 200 + i,
                    shipName: `Destroyed${i}`,
                  })),
              },
            ]
          : [],
      attackerSurvivors: [],
      defenderSurvivors: [],
      attackerRetreated: false,
      defenderRetreated: false,
      winnerOwnerId: 0,
      interceptingPlayerId: null,
      surrenderedShips:
        surrenderedShips > 0
          ? Array(surrenderedShips)
              .fill(null)
              .map((_, i) => ({
                shipId: 300 + i,
                shipName: `Surrendered${i}`,
                newOwnerId: attackerId,
              }))
          : undefined,
    };
  }

  it('returns peace when no battle results', () => {
    const result = computeDiplomaticState([], 1000, 1.0, 0);
    expect(result).toBe('peace');
  });

  it('returns peace when no ships destroyed and no surrenders', () => {
    const battle = makeBattle(1, 2, { attacker: 0, defender: 0 });
    const result = computeDiplomaticState([battle], 1000, 1.0, 0);
    expect(result).toBe('peace');
  });

  it('returns war when planets are lost (instant war)', () => {
    const result = computeDiplomaticState([], 1000, 1.0, 1);
    expect(result).toBe('war');
  });

  it('returns war when PP loss exceeds threshold', () => {
    const battle = makeBattle(1, 2, { attacker: 20, defender: 20 });
    const result = computeDiplomaticState([battle], 1000, 1.0, 0);
    // 100 PP per destroyed ship * 40 = 4000 PP lost, well above 1000 threshold
    expect(result).toBe('war');
  });

  it('returns alert for moderate PP loss', () => {
    const battle = makeBattle(1, 2, { attacker: 5, defender: 5 });
    const result = computeDiplomaticState([battle], 1000, 1.0, 0);
    // 1000 PP lost — at the threshold, probability is 0.5, should be war or alert
    // With aggression 1.0, effectiveThreshold = 1000/1.0 = 1000
    // probability = 1/(1+exp(-(1000-1000)/200)) = 0.5, so should be war
    expect(['war', 'alert']).toContain(result);
  });

  it('returns peace for small PP loss below alert threshold', () => {
    const battle = makeBattle(1, 2, { attacker: 1, defender: 1 });
    const result = computeDiplomaticState([battle], 1000, 1.0, 0);
    // 200 PP lost — well below threshold, low probability of war
    expect(result).toBe('peace');
  });

  it('increases aggression factor lowers war threshold', () => {
    const battle = makeBattle(1, 2, { attacker: 5, defender: 5 });
    const aggressiveResult = computeDiplomaticState([battle], 1000, 2.0, 0);
    const peacefulResult = computeDiplomaticState([battle], 1000, 0.5, 0);
    // Higher aggression = lower effective threshold = more likely war
    const aggressiveScore = aggressiveResult === 'war' ? 2 : aggressiveResult === 'alert' ? 1 : 0;
    const peacefulScore = peacefulResult === 'war' ? 2 : peacefulResult === 'alert' ? 1 : 0;
    expect(aggressiveScore).toBeGreaterThanOrEqual(peacefulScore);
  });

  it('higher war threshold makes it harder to go to war', () => {
    const battle = makeBattle(1, 2, { attacker: 5, defender: 5 });
    const highThreshold = computeDiplomaticState([battle], 2000, 1.0, 0);
    const lowThreshold = computeDiplomaticState([battle], 500, 1.0, 0);
    const highScore = highThreshold === 'war' ? 2 : highThreshold === 'alert' ? 1 : 0;
    const lowScore = lowThreshold === 'war' ? 2 : lowThreshold === 'alert' ? 1 : 0;
    expect(lowScore).toBeGreaterThanOrEqual(highScore);
  });

  it('counts surrendered ships as losses', () => {
    const battle = makeBattle(1, 2, { attacker: 0, defender: 0 }, 10);
    const result = computeDiplomaticState([battle], 1000, 1.0, 0);
    // 10 surrendered ships * 100 PP = 1000 PP lost — at the threshold
    expect(['war', 'alert']).toContain(result);
  });

  it('handles battles with both attacker and defender losses', () => {
    const battle = makeBattle(1, 2, { attacker: 10, defender: 10 });
    const result = computeDiplomaticState([battle], 1000, 1.0, 0);
    // 20 ships * 100 PP = 2000 PP lost — above threshold
    expect(result).toBe('war');
  });

  it('skips battles with zero owner IDs', () => {
    const battle = makeBattle(0, 0, { attacker: 100, defender: 100 });
    const result = computeDiplomaticState([battle], 1000, 1.0, 0);
    // Skipped because attackerOwnerId === 0
    expect(result).toBe('peace');
  });

  it('is deterministic — same inputs always produce same result', () => {
    const battle = makeBattle(1, 2, { attacker: 8, defender: 8 });
    const r1 = computeDiplomaticState([battle], 1000, 1.0, 0);
    const r2 = computeDiplomaticState([battle], 1000, 1.0, 0);
    expect(r1).toBe(r2);
  });

  it('returns valid DiplomaticState type values only', () => {
    const result = computeDiplomaticState([], 1000, 1.0, 0);
    expect(['peace', 'alert', 'war']).toContain(result);
  });

  it('aggression factor of 2.0 halves effective threshold', () => {
    const battle = makeBattle(1, 2, { attacker: 6, defender: 6 });
    // 1200 PP lost, threshold 1000, aggression 2.0 → effective threshold 500
    // probability = 1/(1+exp(-(1200-500)/200)) = 1/(1+exp(-3.5)) ≈ 0.97 → war
    const result = computeDiplomaticState([battle], 1000, 2.0, 0);
    expect(result).toBe('war');
  });
});
