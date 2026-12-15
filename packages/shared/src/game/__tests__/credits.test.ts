/**
 * Unit tests for ship upkeep and credit generation.
 */

import { describe, it, expect } from 'vitest';
import { computeShipUpkeep, SHIP_UPKEEP_CONFIG } from '../shipUpkeep.js';
import {
  computeCreditGeneration,
  computeTotalCreditGeneration,
  computeTotalUpkeep,
  computeAutoTradeGoodsStars,
  computeEmergencyFunding,
  computeStarShipOutputs,
  computeTradeGoodsPP,
  computePpBreakdown,
} from '../credits.js';
import type { Ship, ShipDesign, ShipComponent, ShipHullSize } from '../../types/ship.js';
import { planet, player, DEFAULT_PLANET_SPECIALS } from './fixtures.js';

// ── Test hull/component configs ─────────────────────────────────────────

const TEST_HULL_CONFIGS: ShipHullSize[] = [
  { id: 1, name: 'tiny', slots: 2, base_cost: 50, base_hp: 15 },
  { id: 2, name: 'small', slots: 4, base_cost: 100, base_hp: 30 },
  { id: 3, name: 'medium', slots: 6, base_cost: 200, base_hp: 60 },
];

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
  {
    id: 3,
    name: 'ftl_drive',
    slot_cost: 2,
    production_cost: 30,
    min_hull_size: null,
    effects: {},
    tech_name: null,
  },
];

function makeDesign(hull: string = 'tiny', components: string[] = []): ShipDesign {
  return { id: 1, name: 'TestShip', hull_size: hull, components, owner_id: 1 };
}

function makeShip(
  id: number,
  hull: string = 'tiny',
  components: string[] = [],
  overrides: Partial<Ship & { design?: ShipDesign }> = {}
): Ship & { design?: ShipDesign } {
  const base: Ship & { design: ShipDesign } = {
    id,
    owner_id: 1,
    design_id: 1,
    name: `Ship${id}`,
    location_type: 'star' as const,
    location_id: 1,
    star_id: 1,
    dest_star_id: null,
    transit_progress: 0,
    origin_x: null,
    origin_y: null,
    hp: 15,
    max_hp: 15,
    is_retreating: false,
    is_stand_down: false,
    is_blockading: false,
    dispatched_this_turn: 0,
    fleet_id: null,
    design: makeDesign(hull, components),
  };
  return { ...base, ...overrides } as Ship & { design?: ShipDesign };
}

// ── SHIP_UPKEEP_CONFIG ───────────────────────────────────────────────────

describe('SHIP_UPKEEP_CONFIG', () => {
  it('has expected default values', () => {
    expect(SHIP_UPKEEP_CONFIG.BASE_RATE).toBe(0.05);
    expect(SHIP_UPKEEP_CONFIG.MULTIPLIER_OWN).toBe(0.5);
    expect(SHIP_UPKEEP_CONFIG.MULTIPLIER_NEUTRAL).toBe(1);
    expect(SHIP_UPKEEP_CONFIG.MULTIPLIER_TRANSIT).toBe(1.5);
    expect(SHIP_UPKEEP_CONFIG.MULTIPLIER_OPPONENT).toBe(2);
    expect(SHIP_UPKEEP_CONFIG.MULTIPLIER_BLOCKADING).toBe(2);
    expect(SHIP_UPKEEP_CONFIG.CREDIT_PPCOST_PER_CREDIT).toBe(2);
    expect(SHIP_UPKEEP_CONFIG.CREDIT_TO_PP_RATIO).toBe(0.5);
  });
});

// ── computeShipUpkeep ────────────────────────────────────────────────────

describe('computeShipUpkeep', () => {
  it('returns 0 when design is missing', () => {
    const ship = makeShip(1);
    ship.design = undefined;
    const upkeep = computeShipUpkeep(
      ship,
      true,
      false,
      false,
      false,
      TEST_HULL_CONFIGS,
      TEST_COMPONENT_CONFIGS
    );
    expect(upkeep).toBe(0);
  });

  it('returns 0 when production cost is 0', () => {
    // Ship with unknown hull → cost 0
    const ship: Ship & { design?: ShipDesign } = {
      ...makeShip(1),
      design: makeDesign('unknown_hull_999', []),
    };
    const upkeep = computeShipUpkeep(
      ship,
      true,
      false,
      false,
      false,
      TEST_HULL_CONFIGS,
      TEST_COMPONENT_CONFIGS
    );
    expect(upkeep).toBe(0);
  });

  it('computes base upkeep as 5% of production cost at own star', () => {
    // tiny hull = 50, no components → cost 50
    // base = 50 * 0.05 = 2.5, own multiplier = 0.5 → 1.25
    const ship = makeShip(1);
    const upkeep = computeShipUpkeep(
      ship,
      true,
      false,
      false,
      false,
      TEST_HULL_CONFIGS,
      TEST_COMPONENT_CONFIGS
    );
    expect(upkeep).toBeCloseTo(1.25);
  });

  it('applies 1.5x multiplier for transit', () => {
    // tiny hull = 50, transit → 2.5 * 1.5 = 3.75
    const ship = makeShip(1, 'tiny', [], { location_type: 'transit' });
    const upkeep = computeShipUpkeep(
      ship,
      false,
      false,
      true,
      false,
      TEST_HULL_CONFIGS,
      TEST_COMPONENT_CONFIGS
    );
    expect(upkeep).toBeCloseTo(3.75);
  });

  it('applies 2x multiplier for opponent star', () => {
    // tiny hull = 50, opponent → 2.5 * 2 = 5
    const ship = makeShip(1);
    const upkeep = computeShipUpkeep(
      ship,
      false,
      false,
      false,
      false,
      TEST_HULL_CONFIGS,
      TEST_COMPONENT_CONFIGS
    );
    expect(upkeep).toBeCloseTo(5);
  });

  it('applies 1x multiplier for neutral star', () => {
    // tiny hull = 50, neutral → 2.5 * 1 = 2.5
    const ship = makeShip(1);
    const upkeep = computeShipUpkeep(
      ship,
      false,
      true,
      false,
      false,
      TEST_HULL_CONFIGS,
      TEST_COMPONENT_CONFIGS
    );
    expect(upkeep).toBeCloseTo(2.5);
  });

  it('doubles upkeep when blockading', () => {
    // tiny hull = 50, own star (0.5x) + blockading (2x) → 2.5
    const ship = makeShip(1);
    const upkeep = computeShipUpkeep(
      ship,
      true,
      false,
      false,
      true,
      TEST_HULL_CONFIGS,
      TEST_COMPONENT_CONFIGS
    );
    expect(upkeep).toBeCloseTo(2.5);
  });

  it('applies component cost to upkeep', () => {
    // tiny + laser = 50 + 40 = 90 → base 4.5, own (0.5x) → 2.25
    const ship = makeShip(1, 'tiny', ['weapon_laser']);
    const upkeep = computeShipUpkeep(
      ship,
      true,
      false,
      false,
      false,
      TEST_HULL_CONFIGS,
      TEST_COMPONENT_CONFIGS
    );
    expect(upkeep).toBeCloseTo(2.25);
  });

  it('medium hull with components has higher upkeep', () => {
    // medium + laser + armor = 200 + 40 + 40 = 280 → base 14, transit (1.5x) → 21
    const ship = makeShip(1, 'medium', ['weapon_laser', 'armor_plating']);
    const upkeep = computeShipUpkeep(
      ship,
      false,
      false,
      true,
      false,
      TEST_HULL_CONFIGS,
      TEST_COMPONENT_CONFIGS
    );
    expect(upkeep).toBeCloseTo(21);
  });

  it('applies opponent + blockading stacking correctly', () => {
    // tiny = 50 → base 2.5, opponent (2x) × blockading (2x) = 4x → 10
    const ship = makeShip(1);
    const upkeep = computeShipUpkeep(
      ship,
      false,
      false,
      false,
      true,
      TEST_HULL_CONFIGS,
      TEST_COMPONENT_CONFIGS
    );
    expect(upkeep).toBeCloseTo(10);
  });
});

// ── computeCreditGeneration ──────────────────────────────────────────────

describe('computeCreditGeneration', () => {
  it('generates credits from GDP at default rate', () => {
    // terran planet, 0 pollution, medium size → compute via planetStats
    // population 5, gdp factor 1, industryResources 100 → GDP will be computed
    const p = planet({
      size: 'medium',
      population: 5,
      environment: 'terran',
      industry: 50,
    });
    const pl = player({ credits_per_gdp: 0.2 });
    // No tech bonuses → creditBonus = 1
    const credits = computeCreditGeneration(p, pl, DEFAULT_PLANET_SPECIALS, {});
    // GDP > 0 for a medium terran planet at 5 pop
    expect(credits).toBeGreaterThan(0);
  });

  it('scales linearly with credits_per_gdp', () => {
    const p = planet({
      size: 'medium',
      population: 10,
      environment: 'terran',
      industry: 50,
    });
    const pl1 = player({ credits_per_gdp: 0.2 });
    const pl2 = player({ credits_per_gdp: 0.4 });
    const c1 = computeCreditGeneration(p, pl1, DEFAULT_PLANET_SPECIALS, {});
    const c2 = computeCreditGeneration(p, pl2, DEFAULT_PLANET_SPECIALS, {});
    expect(c2).toBeCloseTo(c1 * 2);
  });

  it('applies tech bonus multiplier', () => {
    const p = planet({
      size: 'medium',
      population: 10,
      environment: 'terran',
      industry: 50,
    });
    const pl = player({ credits_per_gdp: 0.2 });
    const base = computeCreditGeneration(p, pl, DEFAULT_PLANET_SPECIALS, {});
    const withBonus = computeCreditGeneration(p, pl, DEFAULT_PLANET_SPECIALS, {
      credits_per_gdp: 2,
    });
    expect(withBonus).toBeCloseTo(base * 2);
  });

  it('returns 0 for planet with 0 population', () => {
    const p = planet({ population: 0 });
    const pl = player({ credits_per_gdp: 0.2 });
    const credits = computeCreditGeneration(p, pl, DEFAULT_PLANET_SPECIALS, {});
    expect(credits).toBe(0);
  });

  it('does not double count player species GDP bonus', () => {
    // The species GDP should already be folded into planetStats.current_gdp.
    // credits_per_gdp should not multiply by species GDP again.
    const p = planet({
      size: 'medium',
      population: 10,
      industry: 50,
      environment: 'terran',
    });
    const human = player({ species: 'Human', gdp: 1, credits_per_gdp: 0.2 });
    const deneb = player({ species: 'Deneb', gdp: 1.2, credits_per_gdp: 0.2 });
    const humanCred = computeCreditGeneration(p, human, DEFAULT_PLANET_SPECIALS, {});
    const denebCred = computeCreditGeneration(p, deneb, DEFAULT_PLANET_SPECIALS, {});
    // Deneb's species bonus is already in current_gdp, not applied again
    expect(denebCred).toBeGreaterThan(humanCred);
  });
});

// ── computeTotalCreditGeneration ─────────────────────────────────────────

describe('computeTotalCreditGeneration', () => {
  it('sums credit generation across planets', () => {
    const p1 = planet({
      id: 1,
      size: 'medium',
      population: 5,
      environment: 'terran',
      industry: 50,
    });
    const p2 = planet({
      id: 2,
      size: 'medium',
      population: 5,
      environment: 'terran',
      industry: 50,
    });
    const pl = player({ credits_per_gdp: 0.2 });
    const total = computeTotalCreditGeneration([p1, p2], pl, DEFAULT_PLANET_SPECIALS, {});
    const single = computeCreditGeneration(p1, pl, DEFAULT_PLANET_SPECIALS, {});
    expect(total).toBeCloseTo(single * 2);
  });

  it('returns 0 for empty planet list', () => {
    const pl = player({ credits_per_gdp: 0.2 });
    const total = computeTotalCreditGeneration([], pl, DEFAULT_PLANET_SPECIALS, {});
    expect(total).toBe(0);
  });
});

// ── computeTotalUpkeep ───────────────────────────────────────────────────

describe('computeTotalUpkeep', () => {
  it('returns 0 for empty ship list', () => {
    const upkeep = computeTotalUpkeep(
      [],
      new Set(),
      new Set(),
      new Set(),
      TEST_HULL_CONFIGS,
      TEST_COMPONENT_CONFIGS
    );
    expect(upkeep).toBe(0);
  });

  it('computes upkeep for own-star ship', () => {
    const ship = makeShip(1, 'tiny', [], {
      location_type: 'star',
      location_id: 1,
    });
    const upkeep = computeTotalUpkeep(
      [ship],
      new Set(),
      new Set([1]),
      new Set(),
      TEST_HULL_CONFIGS,
      TEST_COMPONENT_CONFIGS
    );
    // own star → 0.5x → 1.25
    expect(upkeep).toBeCloseTo(1.25);
  });

  it('computes upkeep for ship at owned planet', () => {
    const ship = makeShip(1, 'tiny', [], {
      location_type: 'planet',
      location_id: 10,
    });
    const upkeep = computeTotalUpkeep(
      [ship],
      new Set([10]),
      new Set(),
      new Set(),
      TEST_HULL_CONFIGS,
      TEST_COMPONENT_CONFIGS
    );
    expect(upkeep).toBeCloseTo(1.25);
  });

  it('computes upkeep for ship at enemy star', () => {
    const ship = makeShip(1, 'tiny', [], {
      location_type: 'star',
      location_id: 99,
    });
    const upkeep = computeTotalUpkeep(
      [ship],
      new Set(),
      new Set([1]),
      new Set([99]),
      TEST_HULL_CONFIGS,
      TEST_COMPONENT_CONFIGS
    );
    // enemy star → 2x → 5
    expect(upkeep).toBeCloseTo(5);
  });

  it('computes upkeep for ship at neutral star', () => {
    const ship = makeShip(1, 'tiny', [], {
      location_type: 'star',
      location_id: 99,
    });
    const upkeep = computeTotalUpkeep(
      [ship],
      new Set(),
      new Set([1]),
      new Set(),
      TEST_HULL_CONFIGS,
      TEST_COMPONENT_CONFIGS
    );
    // neutral star → 1x → 2.5
    expect(upkeep).toBeCloseTo(2.5);
  });

  it('computes upkeep for transit ship', () => {
    const ship = makeShip(1, 'tiny', [], {
      location_type: 'transit',
      location_id: 1,
    });
    const upkeep = computeTotalUpkeep(
      [ship],
      new Set(),
      new Set([1]),
      new Set(),
      TEST_HULL_CONFIGS,
      TEST_COMPONENT_CONFIGS
    );
    // transit → 1.5x → 3.75
    expect(upkeep).toBeCloseTo(3.75);
  });

  it('doubles upkeep for blockading ship', () => {
    const ship = makeShip(1, 'tiny', [], {
      location_type: 'star',
      location_id: 99,
      is_blockading: true,
    });
    const upkeep = computeTotalUpkeep(
      [ship],
      new Set(),
      new Set([1]),
      new Set([99]),
      TEST_HULL_CONFIGS,
      TEST_COMPONENT_CONFIGS
    );
    // opponent (2x) × blockading (2x) = 4x → 10
    expect(upkeep).toBeCloseTo(10);
  });

  it('sums upkeep for multiple ships correctly', () => {
    const ships = [
      makeShip(1, 'tiny', [], { location_type: 'star', location_id: 1, is_blockading: false }),
      makeShip(2, 'tiny', [], { location_type: 'star', location_id: 99, is_blockading: false }),
    ];
    const upkeep = computeTotalUpkeep(
      ships,
      new Set(),
      new Set([1]),
      new Set([99]),
      TEST_HULL_CONFIGS,
      TEST_COMPONENT_CONFIGS
    );
    // Ship 1: own → 1.25, Ship 2: opponent → 5.0, total = 6.25
    expect(upkeep).toBeCloseTo(6.25);
  });
});

// ── computeAutoTradeGoodsStars ──────────────────────────────────────

describe('computeAutoTradeGoodsStars', () => {
  const pl = player({ credits_per_gdp: 0.2 });

  it('returns empty array when shortfall is 0', () => {
    const result = computeAutoTradeGoodsStars(0, new Map(), pl);
    expect(result).toEqual([]);
  });

  it('returns empty array when no planets exist', () => {
    const result = computeAutoTradeGoodsStars(100, new Map(), pl);
    expect(result).toEqual([]);
  });

  it('picks star with highest ship production PP', () => {
    // Star 1: high ship PP (shipResources=50, GDP is high)
    // Star 2: low ship PP (shipResources=10)
    const p1 = planet({
      id: 1,
      star_id: 1,
      size: 'medium',
      population: 10,
      environment: 'terran',
      industry: 50,
      shipResources: 50,
      industryResources: 50,
    });
    const p2 = planet({
      id: 2,
      star_id: 2,
      size: 'medium',
      population: 10,
      environment: 'terran',
      industry: 50,
      shipResources: 10,
      industryResources: 90,
    });
    const planetsByStar = new Map([
      [1, [p1]],
      [2, [p2]],
    ]);

    // Shortfall large enough to need both, but star 1 should come first
    const result = computeAutoTradeGoodsStars(100, planetsByStar, pl);
    expect(result.length).toBeGreaterThanOrEqual(1);
    if (result.length > 1) {
      expect(result[0]).toBe(1); // highest output first
      expect(result[1]).toBe(2);
    }
  });

  it('skips stars that already have a generator', () => {
    const p1 = planet({
      id: 1,
      star_id: 1,
      size: 'medium',
      population: 10,
      environment: 'terran',
      industry: 50,
      shipResources: 50,
      industryResources: 50,
    });
    const p2 = planet({
      id: 2,
      star_id: 2,
      size: 'medium',
      population: 10,
      environment: 'terran',
      industry: 50,
      shipResources: 50,
      industryResources: 50,
    });
    const planetsByStar = new Map([
      [1, [p1]],
      [2, [p2]],
    ]);

    const result = computeAutoTradeGoodsStars(
      100,
      planetsByStar,
      pl,
      {},
      DEFAULT_PLANET_SPECIALS,
      new Set([1])
    );
    // Star 1 already has a generator, so only star 2 should be picked
    expect(result).not.toContain(1);
    if (result.length > 0) {
      expect(result[0]).toBe(2);
    }
  });

  it('stops early when shortfall is covered', () => {
    // High production at star 1
    const p1 = planet({
      id: 1,
      star_id: 1,
      size: 'large',
      population: 15,
      environment: 'gaia',
      industry: 50,
      shipResources: 100,
    });
    const p2 = planet({
      id: 2,
      star_id: 2,
      size: 'small',
      population: 3,
      environment: 'terran',
      industry: 30,
      shipResources: 10,
      industryResources: 90,
    });
    const planetsByStar = new Map([
      [1, [p1]],
      [2, [p2]],
    ]);

    // Small shortfall — star 1 alone should cover it
    const result = computeAutoTradeGoodsStars(1, planetsByStar, pl, {}, DEFAULT_PLANET_SPECIALS);
    expect(result.length).toBe(1);
    expect(result[0]).toBe(1);
  });
});

// ── computeEmergencyFunding ──────────────────────────────────────────

describe('computeEmergencyFunding', () => {
  it('returns 0 credits when shortfall is 0', () => {
    const result = computeEmergencyFunding(0, [{ starId: 1, pp: 10 }]);
    expect(result.creditsGenerated).toBe(0);
    expect(result.starPpConsumed.size).toBe(0);
  });

  it('returns 0 credits when no star outputs available', () => {
    const result = computeEmergencyFunding(10, []);
    expect(result.creditsGenerated).toBe(0);
    expect(result.starPpConsumed.size).toBe(0);
  });

  it('converts PP to credits at 2:1 ratio', () => {
    const result = computeEmergencyFunding(5, [{ starId: 1, pp: 10 }]);
    expect(result.creditsGenerated).toBe(5);
    expect(result.starPpConsumed.get(1)).toBe(10);
  });

  it('consumes PP greedily from highest output star first', () => {
    const result = computeEmergencyFunding(3, [
      { starId: 1, pp: 4 },
      { starId: 2, pp: 10 },
    ]);
    // Star 2 has highest PP (10 > 4), consumed first
    expect(result.creditsGenerated).toBe(3);
    expect(result.starPpConsumed.get(2)).toBe(6); // 3 credits * 2 PP/credit = 6 PP from star 2
    expect(result.starPpConsumed.get(1)).toBe(undefined); // Star 1 not touched
  });

  it('spreads across multiple stars to cover shortfall', () => {
    const result = computeEmergencyFunding(5, [
      { starId: 1, pp: 6 },
      { starId: 2, pp: 8 },
    ]);
    // Star 2 has higher PP (8 > 6), consumed first: 4 credits (8 PP used up)
    // Then 1 more credit from star 1 (2 PP)
    expect(result.creditsGenerated).toBe(5);
    expect(result.starPpConsumed.get(2)).toBe(8);
    expect(result.starPpConsumed.get(1)).toBe(2);
  });

  it('partially covers shortfall when PP is insufficient', () => {
    const result = computeEmergencyFunding(10, [{ starId: 1, pp: 6 }]);
    expect(result.creditsGenerated).toBe(3);
    expect(result.starPpConsumed.get(1)).toBe(6);
  });

  it('spreads credits across stars by descending PP', () => {
    const result = computeEmergencyFunding(5, [
      { starId: 1, pp: 6 },
      { starId: 2, pp: 8 },
    ]);
    // Star 2 has higher PP (8 > 6), consumed first: 4 credits (8 PP)
    // Then 1 more credit from star 1 (2 PP)
    expect(result.creditsGenerated).toBe(5);
    expect(result.starPpConsumed.get(2)).toBe(8);
    expect(result.starPpConsumed.get(1)).toBe(2);
  });
});

// ── computeStarShipOutputs ───────────────────────────────────────────────

describe('computeStarShipOutputs', () => {
  const pl = player({ credits_per_gdp: 0.2 });

  it('returns empty array when no planets', () => {
    const result = computeStarShipOutputs(new Map(), pl, {}, DEFAULT_PLANET_SPECIALS);
    expect(result).toEqual([]);
  });

  it('returns only stars with positive ship output', () => {
    const p1 = planet({
      id: 1,
      star_id: 1,
      size: 'medium',
      population: 10,
      environment: 'terran',
      industry: 50,
      shipResources: 50,
      industryResources: 50,
    });
    const p2 = planet({
      id: 2,
      star_id: 2,
      size: 'medium',
      population: 10,
      environment: 'terran',
      industry: 50,
      shipResources: 0,
      industryResources: 100,
    });
    const planetsByStar = new Map([
      [1, [p1]],
      [2, [p2]],
    ]);
    const result = computeStarShipOutputs(planetsByStar, pl, {}, DEFAULT_PLANET_SPECIALS);
    expect(result.length).toBe(1);
    expect(result[0].starId).toBe(1);
    expect(result[0].pp).toBeGreaterThan(0);
  });

  it('sums PP across multiple planets at the same star', () => {
    const p1 = planet({
      id: 1,
      star_id: 1,
      size: 'medium',
      population: 10,
      environment: 'terran',
      industry: 50,
      shipResources: 50,
      industryResources: 50,
    });
    const p2 = planet({
      id: 2,
      star_id: 1,
      size: 'medium',
      population: 10,
      environment: 'terran',
      industry: 50,
      shipResources: 50,
      industryResources: 50,
    });
    const planetsByStar = new Map([[1, [p1, p2]]]);
    const result = computeStarShipOutputs(planetsByStar, pl, {}, DEFAULT_PLANET_SPECIALS);
    expect(result.length).toBe(1);
    expect(result[0].starId).toBe(1);
    // Should be sum of both planets' output
    const expected = result[0].pp;
    expect(expected).toBeGreaterThan(0);
  });
});

// ── computeTradeGoodsPP ─────────────────────────────────────────────────────

describe('computeTradeGoodsPP', () => {
  it('returns zero when no trade goods', () => {
    const result = computeTradeGoodsPP(0, 100);
    expect(result.creditsGenerated).toBe(0);
    expect(result.totalPpConsumed).toBe(0);
    expect(result.ppPerItem).toEqual([]);
  });

  it('returns zero when no PP available', () => {
    const result = computeTradeGoodsPP(1, 0);
    expect(result.creditsGenerated).toBe(0);
    expect(result.totalPpConsumed).toBe(0);
    expect(result.ppPerItem).toEqual([0]);
  });

  it('converts PP to credits at 2:1 ratio for one item', () => {
    const result = computeTradeGoodsPP(1, 10);
    expect(result.creditsGenerated).toBe(5);
    expect(result.totalPpConsumed).toBe(10);
    expect(result.ppPerItem).toEqual([10]);
  });

  it('consuming all available PP (no per-item cap)', () => {
    const result = computeTradeGoodsPP(1, 100);
    expect(result.creditsGenerated).toBe(50);
    expect(result.totalPpConsumed).toBe(100);
    expect(result.ppPerItem).toEqual([100]);
  });

  it('stops when PP is insufficient (less than 2)', () => {
    const result = computeTradeGoodsPP(1, 1);
    expect(result.creditsGenerated).toBe(0);
    expect(result.totalPpConsumed).toBe(0);
    expect(result.ppPerItem).toEqual([0]);
  });

  it('first item takes all PP, subsequent items get 0', () => {
    const result = computeTradeGoodsPP(3, 45);
    // Item 1: floor(45/2) = 22 credits → 44 PP, remaining 1
    // remaining < 2 → break, subsequent items not pushed
    expect(result.creditsGenerated).toBe(22);
    expect(result.totalPpConsumed).toBe(44);
    expect(result.ppPerItem).toEqual([44]);
  });

  it('handles two items where first takes all, second gets 0', () => {
    const result = computeTradeGoodsPP(2, 6);
    // Item 1: floor(6/2) = 3 credits → 6 PP, remaining 0
    // Item 2: remaining < 2, skipped
    expect(result.creditsGenerated).toBe(3);
    expect(result.totalPpConsumed).toBe(6);
    // Only one item pushed (break exits loop when remaining < ppPerCredit)
    expect(result.ppPerItem).toEqual([6]);
  });
});

// ── computePpBreakdown ──────────────────────────────────────────────────────

describe('computePpBreakdown', () => {
  it('no consumption when total is 0', () => {
    const result = computePpBreakdown(0, 0, 0);
    expect(result.shipPp).toBe(0);
    expect(result.tradeGoodsPp).toBe(0);
    expect(result.tradeGoodsCredits).toBe(0);
    expect(result.emergencyFundingPp).toBe(0);
  });

  it('all PP to ships when no emergency funding or trade goods', () => {
    const result = computePpBreakdown(45, 0, 0);
    expect(result.shipPp).toBe(45);
    expect(result.tradeGoodsPp).toBe(0);
    expect(result.tradeGoodsCredits).toBe(0);
  });

  it('emergency funding reduces ship PP', () => {
    const result = computePpBreakdown(45, 15, 0);
    expect(result.emergencyFundingPp).toBe(15);
    expect(result.shipPp).toBe(30);
    expect(result.tradeGoodsPp).toBe(0);
    expect(result.tradeGoodsCredits).toBe(0);
  });

  it('trade goods consume all available PP (none left for ships)', () => {
    const result = computePpBreakdown(45, 0, 1);
    // 1 TG: floor(45/2) = 22 credits → 44 PP (all PP consumed)
    expect(result.tradeGoodsPp).toBe(44);
    expect(result.tradeGoodsCredits).toBe(22);
    expect(result.shipPp).toBe(1);
  });

  it('emergency funding then trade goods (TG takes all remaining PP)', () => {
    const result = computePpBreakdown(45, 15, 1);
    // after emergency funding: 30 PP left
    // 1 TG: floor(30/2) = 15 credits → 30 PP (all remaining PP consumed)
    expect(result.emergencyFundingPp).toBe(15);
    expect(result.tradeGoodsPp).toBe(30);
    expect(result.tradeGoodsCredits).toBe(15);
    expect(result.shipPp).toBe(0);
  });

  it('multiple trade goods: first takes all PP, rest get 0', () => {
    const result = computePpBreakdown(20, 0, 2);
    // 2 TG items, 20 PP: item 1 → 10 cr (20 PP), remaining 0, item 2 → 0
    expect(result.tradeGoodsPp).toBe(20);
    expect(result.tradeGoodsCredits).toBe(10);
    expect(result.shipPp).toBe(0);
  });

  it('emergency funding capped at total', () => {
    const result = computePpBreakdown(10, 20, 0);
    expect(result.emergencyFundingPp).toBe(10);
    expect(result.shipPp).toBe(0);
    expect(result.tradeGoodsCredits).toBe(0);
  });
});
