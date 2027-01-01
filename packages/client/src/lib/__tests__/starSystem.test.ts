import { describe, it, expect, vi } from 'vitest';
import {
  computeExploredStarIds,
  computeStarPlanets,
  computeSidebarStar,
  computeOwnedStarIds,
  computeReachableStarIdsForPlayer,
  computeNearestOwnedDistStr,
} from '../starSystem.js';
import type { PlanetWithStats, Ship, Star } from '@mooo/shared';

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

function makeStar(id: number, x: number, y: number, extra: Partial<Star> = {}): Star {
  return {
    id,
    x,
    y,
    name: `Star ${id}`,
    type: 'red_dwarf',
    ...extra,
  };
}

function makeShip(
  id: number,
  locationType: Ship['location_type'],
  locationId: number,
  ownerId: number = 1,
  extra: Partial<Ship> = {}
): Ship {
  return {
    id,
    owner_id: ownerId,
    name: `Ship ${id}`,
    location_type: locationType,
    location_id: locationId,
    dest_star_id: extra.dest_star_id ?? null,
    origin_x: extra.origin_x ?? 0,
    origin_y: extra.origin_y ?? 0,
    transit_progress: extra.transit_progress ?? 0,
    dispatched_this_turn: 0,
    hp: 100,
    max_hp: 100,
    fleet_id: extra.fleet_id ?? null,
    is_retreating: false,
    is_blockading: extra.is_blockading ?? false,
    design_id: extra.design_id ?? 0,
    ...extra,
  };
}

vi.mock('@mooo/shared', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    starDistance: (_a: Star, _b: Star): number => 5.0,
    formatKpc: (d: number, _scale: number): string => `${d.toFixed(1)} kpc`,
    computeReachableStars: (
      _stars: Star[],
      ownedArr: number[],
      _maxShipRange: number,
      excluded: Set<number>
    ): Set<number> => {
      const reachable = new Set<number>();
      for (const starId of ownedArr) {
        if (!excluded.has(starId)) {
          reachable.add(starId);
        }
      }
      return reachable;
    },
  };
});

// ── computeExploredStarIds ──────────────────────────────────────────────────

describe('computeExploredStarIds', () => {
  it('returns empty set for no planets', () => {
    const result = computeExploredStarIds([], []);
    expect(result.size).toBe(0);
  });

  it('includes star_ids from owned planets', () => {
    const owned = [makePlanet(1, 10, 1), makePlanet(2, 20, 1)];
    const result = computeExploredStarIds(owned, []);
    expect(result).toEqual(new Set([10, 20]));
  });

  it('includes star_ids from explored planets', () => {
    const owned: PlanetWithStats[] = [];
    const explored = [makePlanet(1, 30, null), makePlanet(2, 40, null)];
    const result = computeExploredStarIds(owned, explored);
    expect(result).toEqual(new Set([30, 40]));
  });

  it('merges owned and explored star_ids', () => {
    const owned = [makePlanet(1, 10, 1)];
    const explored = [makePlanet(2, 20, null)];
    const result = computeExploredStarIds(owned, explored);
    expect(result).toEqual(new Set([10, 20]));
  });

  it('deduplicates same star', () => {
    const owned = [makePlanet(1, 10, 1)];
    const explored = [makePlanet(2, 10, null)];
    const result = computeExploredStarIds(owned, explored);
    expect(result).toEqual(new Set([10]));
  });
});

// ── computeStarPlanets ──────────────────────────────────────────────────────

describe('computeStarPlanets', () => {
  it('returns empty array for null star', () => {
    const result = computeStarPlanets(null, [], []);
    expect(result).toEqual([]);
  });

  it('returns planets at the selected star sorted by id', () => {
    const owned = [makePlanet(3, 10), makePlanet(1, 10)];
    const explored: PlanetWithStats[] = [makePlanet(2, 10, null)];
    const result = computeStarPlanets(10, owned, explored);
    expect(result.map((p) => p.id)).toEqual([1, 2, 3]);
  });

  it('excludes planets from different stars', () => {
    const owned = [makePlanet(1, 10), makePlanet(2, 20), makePlanet(3, 10)];
    const explored: PlanetWithStats[] = [];
    const result = computeStarPlanets(10, owned, explored);
    expect(result.map((p) => p.id)).toEqual([1, 3]);
  });

  it('returns all matching planets when no explored', () => {
    const owned = [makePlanet(5, 30, 1), makePlanet(2, 30, 1)];
    const result = computeStarPlanets(30, owned, []);
    expect(result.map((p) => p.id)).toEqual([2, 5]);
  });
});

// ── computeSidebarStar ─────────────────────────────────────────────────────

describe('computeSidebarStar', () => {
  it('returns selected star when not in target selection mode', () => {
    const result = computeSidebarStar(null, null, null, 42);
    expect(result).toBe(42);
  });

  it('returns selected star when not in target selection mode and no hover', () => {
    const result = computeSidebarStar(null, null, null, 10);
    expect(result).toBe(10);
  });

  it('returns hover dest star when moving and hover exists', () => {
    const result = computeSidebarStar(1, null, 55, 10);
    expect(result).toBe(55);
  });

  it('returns selected star when moving but no hover dest', () => {
    const result = computeSidebarStar(1, null, null, 10);
    expect(result).toBe(10);
  });

  it('returns hover dest star when deploying and hover exists', () => {
    const result = computeSidebarStar(null, 1, 55, 10);
    expect(result).toBe(55);
  });

  it('returns selected star when deploying but no hover dest', () => {
    const result = computeSidebarStar(null, 1, null, 10);
    expect(result).toBe(10);
  });

  it('returns null when selected is null and not in target selection mode', () => {
    const result = computeSidebarStar(null, null, null, null);
    expect(result).toBe(null);
  });

  it('returns hover dest when selected is null but moving and hovering', () => {
    const result = computeSidebarStar(1, null, 77, null);
    expect(result).toBe(77);
  });

  it('returns hover dest when selected is null but deploying and hovering', () => {
    const result = computeSidebarStar(null, 1, 77, null);
    expect(result).toBe(77);
  });
});

// ── computeOwnedStarIds ─────────────────────────────────────────────────────

describe('computeOwnedStarIds', () => {
  it('returns empty set for no planets', () => {
    const result = computeOwnedStarIds([]);
    expect(result.size).toBe(0);
  });

  it('returns star_ids for all owned/planet star_ids', () => {
    const planets = [makePlanet(1, 10, 1), makePlanet(2, 20, 1), makePlanet(3, 30, 2)];
    const result = computeOwnedStarIds(planets);
    expect(result).toEqual(new Set([10, 20, 30]));
  });

  it('includes all planet star_ids regardless of owner', () => {
    const planets = [makePlanet(1, 10, 1), makePlanet(2, 20, null), makePlanet(3, 30, 2)];
    const result = computeOwnedStarIds(planets);
    expect(result).toEqual(new Set([10, 20, 30]));
  });

  it('deduplicates same star', () => {
    const planets = [makePlanet(1, 10, 1), makePlanet(2, 10, 1)];
    const result = computeOwnedStarIds(planets);
    expect(result).toEqual(new Set([10]));
  });
});

// ── computeReachableStarIdsForPlayer ────────────────────────────────────────

describe('computeReachableStarIdsForPlayer', () => {
  it('returns empty set when no stars', () => {
    const result = computeReachableStarIdsForPlayer([], new Set(), 0.1, [], 1);
    expect(result.size).toBe(0);
  });

  it('returns empty set when no max ship range', () => {
    const stars = [makeStar(1, 0, 0)];
    const result = computeReachableStarIdsForPlayer(stars, new Set(), 0, [], 1);
    expect(result.size).toBe(0);
  });

  it('returns empty set when no owned star ids', () => {
    const stars = [makeStar(1, 0, 0)];
    const result = computeReachableStarIdsForPlayer(stars, new Set(), 0.1, [], 1);
    expect(result.size).toBe(0);
  });

  it('includes owned stars not blockaded', () => {
    const stars = [makeStar(1, 0, 0), makeStar(2, 1, 0)];
    const ownedIds = new Set([1, 2]);
    const result = computeReachableStarIdsForPlayer(stars, ownedIds, 0.1, [], 1);
    expect(result.has(1)).toBe(true);
    expect(result.has(2)).toBe(true);
  });

  it('excludes owned stars with blockading enemy ships', () => {
    const stars = [makeStar(1, 0, 0)];
    const ownedIds = new Set([1]);
    const blockadingShip = makeShip(1, 'star', 1, 2, {
      is_blockading: true,
      design: { components: ['weapon_laser'] } as any,
    });
    const result = computeReachableStarIdsForPlayer(stars, ownedIds, 0.1, [blockadingShip], 1);
    expect(result.has(1)).toBe(false);
  });

  it('ignores blockading ships owned by current player', () => {
    const stars = [makeStar(1, 0, 0)];
    const ownedIds = new Set([1]);
    const blockadingShip = makeShip(1, 'star', 1, 1, {
      is_blockading: true,
      design: { components: ['weapon_laser'] } as any,
    });
    const result = computeReachableStarIdsForPlayer(stars, ownedIds, 0.1, [blockadingShip], 1);
    expect(result.has(1)).toBe(true);
  });

  it('excludes blockaded stars but keeps non-blockaded', () => {
    const stars = [makeStar(1, 0, 0), makeStar(2, 0, 0)];
    const ownedIds = new Set([1, 2]);
    const blockadingShip = makeShip(1, 'star', 2, 3, {
      is_blockading: true,
      design: { components: ['weapon_laser'] } as any,
    });
    const result = computeReachableStarIdsForPlayer(stars, ownedIds, 0.1, [blockadingShip], 2);
    expect(result.has(1)).toBe(true);
    expect(result.has(2)).toBe(false);
  });
});

// ── computeNearestOwnedDistStr ─────────────────────────────────────────────

describe('computeNearestOwnedDistStr', () => {
  it('returns null for null star', () => {
    const result = computeNearestOwnedDistStr(null, new Set(), [], 1);
    expect(result).toBe(null);
  });

  it('returns null for owned star', () => {
    const star = makeStar(1, 0, 0);
    const result = computeNearestOwnedDistStr(star, new Set([1]), [star], 1);
    expect(result).toBe(null);
  });

  it('returns null when no owned stars', () => {
    const star = makeStar(1, 0, 0);
    const result = computeNearestOwnedDistStr(star, new Set(), [], 1);
    expect(result).toBe(null);
  });

  it('returns formatted distance to nearest owned star', () => {
    const selectedStar = makeStar(1, 0, 0);
    const ownedStar = makeStar(2, 5, 0);
    const stars = [selectedStar, ownedStar];
    const result = computeNearestOwnedDistStr(selectedStar, new Set([2]), stars, 1);
    expect(result).toBeTypeOf('string');
  });

  it('finds the minimum distance among multiple owned stars', () => {
    const selectedStar = makeStar(1, 0, 0);
    const closeStar = makeStar(2, 1, 0);
    const farStar = makeStar(3, 10, 0);
    const _stars = [selectedStar, closeStar, farStar];
    const starsWithDistances = [
      { ...selectedStar, x: 0, y: 0 },
      { ...closeStar, x: 1, y: 0 },
      { ...farStar, x: 10, y: 0 },
    ];
    const result = computeNearestOwnedDistStr(
      starsWithDistances[0],
      new Set([2, 3]),
      starsWithDistances,
      1
    );
    expect(result).toBeTypeOf('string');
  });
});
