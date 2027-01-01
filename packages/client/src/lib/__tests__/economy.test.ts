import { describe, it, expect, vi } from 'vitest';
import { computeIsColonizable, computeShipUpkeepDetails } from '../economy.js';
import {
  computeCreditsNeededForQueueItem,
  computeQueueItemProgress,
  computeStarBuildQueueETA,
} from '@mooo/shared';
import type {
  PlanetWithStats,
  Player,
  ShipComponent,
  PlanetSpecialBonus,
  ShipHullSize,
  Ship,
  ShipBuildQueueItem,
} from '@mooo/shared';

// ── Fixtures ─────────────────────────────────────────────────────────────────

function makePlanet(
  id: number,
  starId: number,
  ownerId: number | null = 1,
  extra: Partial<PlanetWithStats> = {}
): PlanetWithStats {
  return {
    id,
    star_id: starId,
    name: `Planet ${id}`,
    environment: 'terran',
    size: 'medium',
    special: 'none',
    max_pop: 9.6,
    owner_id: ownerId,
    industry: 50,
    population: 5,
    defense: 0,
    troops: 0,
    pollution: 0,
    focus: 'industryResources',
    lockedSliders: '',
    shipResources: 0,
    defenseResources: 0,
    industryResources: 100,
    ecoResources: 0,
    researchResources: 0,
    terraform_progress: 0,
    terraform_count: 0,
    stats: {
      useable_industry: 50,
      max_industry: 100,
      current_gdp: 500,
      clean_eco_cost: 10,
      bonus: { gdp: 0, research: 0, pop_growth: 0 },
    },
    ...extra,
  };
}

function makePlayer(overrides: Partial<Player> = {}): Player {
  return {
    id: 1,
    name: 'P1',
    color: '#fff',
    species: 'Human',
    homeworld_name: 'Earth',
    optimal_env: 'terran',
    gdp: 1,
    research: 1,
    research_per_capita: 1,
    research_chance: 0.1,
    industry_per_capita: 10,
    pop_growth: 0.07,
    waste: 1,
    additional_pop_cost: 200,
    industry_cost: 10,
    waste_cost: 0.5,
    defense_cost: 1000,
    troop_factor: 0.5,
    troop_attack: 1.0,
    troop_regeneration: 0.1,
    detection_range: 0.05,
    ship_detection_range: 0.01,
    ftl_speed: 0.01,
    max_ship_range: 0.1,
    empire_focus: 'balanced',
    can_redirect_ships: 0,
    can_intercept: 0,
    warp_field_disruptor: 0,
    deep_warp_bubble: 0,
    colony_multiplier: 1,
    terraform_level: 0,
    research_points: 0,
    turn: 0,
    status: 'active' as const,
    surrender_chance: 0.2,
    xeno_friendliness: 1.0,
    credits_per_gdp: 0.2,
    credits: 0,
    aggression_factor: 1.0,
    war_threshold_pp: 1000,
    ai_difficulty: 'medium',
    colonizable_env: ['terran'],
    ...overrides,
  };
}

function _makeShip(
  id: number,
  locationType: Ship['location_type'],
  locationId: number,
  extra: Partial<Ship> = {}
): Ship {
  return {
    id,
    owner_id: 1,
    name: `Ship ${id}`,
    location_type: locationType,
    location_id: locationId,
    dest_star_id: null,
    origin_x: 0,
    origin_y: 0,
    transit_progress: 0,
    dispatched_this_turn: 0,
    hp: 100,
    max_hp: 100,
    fleet_id: null,
    is_retreating: false,
    is_blockading: false,
    design_id: extra.design_id ?? 0,
    ...extra,
  };
}

vi.mock('@mooo/shared', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    isEnvironmentColonizable: (env: string, player: Player): boolean => {
      return (player.colonizable_env ?? []).includes(env);
    },
    computeTechBonuses: (_studiedTechs: any[]) => ({}),
    computeTotalCreditGeneration: (
      _planets: PlanetWithStats[],
      _player: Player,
      _planetSpecials: PlanetSpecialBonus[],
      _techBonuses: any
    ): number => 100,
    computeTotalUpkeep: (
      _ships: Ship[],
      _ownedPlanetIds: Set<number>,
      _ownedStarIds: Set<number>,
      _opponentStarIds: Set<number>,
      _hullSizes: ShipHullSize[],
      _shipComponents: ShipComponent[]
    ): number => 30,
    computeEmpireResearchBreakdown: (
      planets: PlanetWithStats[],
      _player: Player,
      _planetSpecials: PlanetSpecialBonus[],
      _techBonuses: any,
      factors?: Map<number, number> | Record<string, number>
    ) => {
      let base = 0;
      let joint = 0;
      for (const planet of planets) {
        base += 10;
        const factor =
          factors && 'get' in factors
            ? ((factors as Map<number, number>).get(planet.id) ?? 0)
            : ((factors as Record<string, number> | undefined)?.[String(planet.id)] ?? 0);
        joint += 10 * factor;
      }
      return { base, joint, total: base + joint };
    },
    computeShipUpkeep: (
      _ship: Ship,
      isOwnStar: boolean,
      isNeutralStar: boolean,
      isTransit: boolean
    ): number => (isOwnStar ? 1 : isNeutralStar ? 2 : isTransit ? 3 : 4),
    computeShipUpkeepFactor: (
      isOwnStar: boolean,
      isNeutralStar: boolean,
      isTransit: boolean,
      isBlockading: boolean
    ) => ({
      factor: isOwnStar ? 1 : isNeutralStar ? 2 : isTransit ? 1.5 : 1,
      reason: isBlockading ? 'blockading' : 'test',
    }),
  };
});

// ── computeIsColonizable ────────────────────────────────────────────────────

describe('computeIsColonizable', () => {
  it('returns false for null planet', () => {
    expect(computeIsColonizable(null, makePlayer())).toBe(false);
  });

  it('returns false for null player', () => {
    const planet = makePlanet(1, 10);
    expect(computeIsColonizable(planet, null)).toBe(false);
  });

  it('returns false for both null', () => {
    expect(computeIsColonizable(null, null)).toBe(false);
  });

  it('returns true when environment is colonizable', () => {
    const planet = makePlanet(1, 10, null, { environment: 'terran' });
    const player = makePlayer({ colonizable_env: ['terran'] });
    expect(computeIsColonizable(planet, player)).toBe(true);
  });

  it('returns false when environment is not colonizable', () => {
    const planet = makePlanet(1, 10, null, { environment: 'barren' });
    const player = makePlayer({ colonizable_env: ['terran'] });
    expect(computeIsColonizable(planet, player)).toBe(false);
  });

  it('returns false when colonizable_env is empty', () => {
    const planet = makePlanet(1, 10, null, { environment: 'terran' });
    const player = makePlayer({ colonizable_env: [] });
    expect(computeIsColonizable(planet, player)).toBe(false);
  });
});

// ── computeCreditsIncomePerTurn ──────────────────────────────────────────────

describe('computeShipUpkeepDetails', () => {
  const baseShip = {
    id: 1,
    owner_id: 1,
    name: 'Scout',
    location_type: 'star' as const,
    location_id: 10,
    dest_star_id: null,
    origin_x: 0,
    origin_y: 0,
    transit_progress: 0,
    dispatched_this_turn: 0,
    hp: 10,
    max_hp: 10,
    fleet_id: null,
    is_retreating: false,
    is_blockading: false,
    design_id: 1,
    design: { id: 1, name: 'Scout', hull_size: 'tiny', components: [] },
  } as unknown as Ship;

  const ctx = {
    ownedPlanetIds: new Set([20]),
    ownedStarIds: new Set([10]),
    opponentStarIds: new Set([30]),
    starsById: new Map([
      [10, { id: 10, name: 'Home' }],
      [20, { id: 20, name: 'Dest' }],
      [30, { id: 30, name: 'Enemy' }],
    ]) as any,
    planetsById: new Map([
      [20, { id: 20, star_id: 10, name: 'Homeworld' }],
      [21, { id: 21, star_id: 30, name: 'Enemy World' }],
    ]) as any,
    hullSizes: [] as any,
    shipComponents: [] as any,
  };

  it('classifies owned star and labels location', () => {
    const d = computeShipUpkeepDetails(baseShip, ctx);
    expect(d.isOwnStar).toBe(true);
    expect(d.isTransit).toBe(false);
    expect(d.locationLabel).toBe('Home');
    expect(d.upkeep).toBe(1);
  });

  it('classifies transit with destination label', () => {
    const d = computeShipUpkeepDetails(
      { ...baseShip, location_type: 'transit', location_id: 10, dest_star_id: 20 },
      ctx
    );
    expect(d.isTransit).toBe(true);
    expect(d.locationLabel).toBe('Dest');
    expect(d.upkeep).toBe(3);
  });

  it('classifies neutral star', () => {
    const d = computeShipUpkeepDetails({ ...baseShip, location_id: 99 }, ctx);
    expect(d.isOwnStar).toBe(false);
    expect(d.isNeutralStar).toBe(true);
  });
});

describe('queue item progress and ETA helpers', () => {
  const item = {
    id: 1,
    design_id: 1,
    total_cost: 100,
    production_points_invested: 40,
    credits_allocated: 10,
    is_trade_goods: false,
    is_repeat: false,
  } as unknown as ShipBuildQueueItem;

  it('computes progress and credits needed from shared cost ratio', () => {
    const progress = computeQueueItemProgress(item, undefined, [], []);
    expect(progress.totalPp).toBe(100);
    // 10 credits * 0.5 PP/credit = 5 PP from credits, 40 invested => 45
    expect(progress.progressPp).toBe(45);
    // remaining 55 PP / 0.5 = 110 credits
    expect(computeCreditsNeededForQueueItem(item, undefined, [], [])).toBe(110);
  });

  it('computes per-item ETA and blocks items after trade goods/repeat', () => {
    const queue = [
      { ...item, id: 1, total_cost: 100, production_points_invested: 0, credits_allocated: 0 },
      { ...item, id: 2, total_cost: 50, production_points_invested: 0, credits_allocated: 0 },
      {
        ...item,
        id: 3,
        total_cost: 50,
        production_points_invested: 0,
        credits_allocated: 0,
        is_trade_goods: true,
      },
      { ...item, id: 4, total_cost: 50, production_points_invested: 0, credits_allocated: 0 },
    ] as ShipBuildQueueItem[];
    const eta = computeStarBuildQueueETA(queue, 60, new Map(), [], []);
    expect(eta[0]).toBe(2);
    expect(eta[1]).toBe(3);
    expect(eta[2]).toBe(Infinity);
    expect(eta[3]).toBe(Infinity);
  });
});
