/**
 * Integration tests for generateGalaxy().
 *
 * Uses an in-memory SQLite pool (same shim as routes integration tests) and
 * mocks sharp so no PNG file is required.  The galaxy helpers themselves are
 * real; only I/O is replaced.
 *
 * The "every star has at least one planet" invariant is enforced by
 * samplePlanetCount() in galaxyHelpers.ts and unit-tested there directly.
 * These integration tests confirm the full pipeline wires up correctly.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ADVANCED_EMPIRE } from '@mooo/shared';
import { createTestDb } from '../../__tests__/testDb.js';

// ----------------------------------------------------------------
// In-memory DB — reassigned per test
// ----------------------------------------------------------------
let currentPool: ReturnType<typeof createTestDb>;

vi.mock('../../db/connection.js', () => ({
  get pool() {
    return currentPool;
  },
  async resetAutoIncrement(tableName: string) {
    await currentPool.execute(`DELETE FROM sqlite_sequence WHERE name = '${tableName}'`);
  },
}));

// Mock sharp so the generator falls through to the "no image" code path
// (flat grey pixel, uniform probability weighting).
vi.mock('sharp', () => ({
  default: () => ({
    ensureAlpha: () => ({
      raw: () => ({
        toBuffer: () => Promise.reject(new Error('no image')),
      }),
    }),
  }),
}));

// Import generator AFTER mocks are hoisted
const { generateGalaxy } = await import('../generator.js');
const { StarsRepo } = await import('../../db/repositories/StarsRepo.js');
const { PlanetsRepo } = await import('../../db/repositories/PlanetsRepo.js');
const { ShipDesignsRepo } = await import('../../db/repositories/ShipDesignsRepo.js');
const { ShipsRepo } = await import('../../db/repositories/ShipsRepo.js');
const { PlayersRepo } = await import('../../db/repositories/PlayersRepo.js');

// ----------------------------------------------------------------

describe('generateGalaxy', () => {
  beforeEach(() => {
    currentPool = createTestDb();
  });

  afterEach(() => {
    currentPool?.close();
  });

  it('every star has at least one planet', async () => {
    await generateGalaxy(10, 2);

    const stars = await StarsRepo.getAll();
    expect(stars).toHaveLength(10);

    for (const star of stars) {
      const planets = await PlanetsRepo.getByStarId(star.id);
      expect(
        planets.length,
        `star "${star.name}" (id ${star.id}) has no planets`
      ).toBeGreaterThanOrEqual(1);
    }
  });

  it('returns the id of the first player', async () => {
    const playerId = await generateGalaxy(5, 2);
    expect(typeof playerId).toBe('number');
    expect(playerId).toBeGreaterThan(0);
  });

  it('first numPlayers stars are yellow (homeworld systems)', async () => {
    await generateGalaxy(10, 3);

    const stars = await StarsRepo.getAll();
    for (const star of stars.slice(0, 3)) {
      expect(star.type, `starting star "${star.name}" should be yellow`).toBe('yellow');
    }
  });

  it('ship designs do not accumulate across galaxy generations', async () => {
    // Generate first galaxy
    await generateGalaxy(5, 2);
    const firstGenerationPlayers = await PlayersRepo.getAll();
    const _firstGenerationShips = await ShipsRepo.getAll();
    const _firstGenerationDesigns = await ShipDesignsRepo.getAll();
    expect(firstGenerationPlayers.length).toBe(2);

    // Manually add some ship designs and ships to simulate game state
    const testDesign = await ShipDesignsRepo.create(
      'Test Ship',
      'small',
      ['ftl_drive'],
      firstGenerationPlayers[0].id
    );
    const testShip = await ShipsRepo.insert({
      name: 'Test Ship',
      owner_id: firstGenerationPlayers[0].id,
      design_id: testDesign.id,
      location_type: 'star',
      location_id: 1,
      dest_star_id: null,
      transit_progress: 0,
      origin_x: null,
      origin_y: null,
      hp: 100,
      max_hp: 100,
      is_retreating: false,
      fleet_id: null,
    });

    // Generate second galaxy - should have clean slate
    await generateGalaxy(5, 2);
    const secondGenerationPlayers = await PlayersRepo.getAll();
    const secondGenerationShips = await ShipsRepo.getAll();
    const secondGenerationDesigns = await ShipDesignsRepo.getAll();

    // Player IDs should start from 1 again
    expect(secondGenerationPlayers[0].id).toBe(1);
    expect(secondGenerationPlayers.length).toBe(2);

    // Ship designs should be empty (generateGalaxy doesn't create designs, that's the route's job)
    expect(secondGenerationDesigns).toHaveLength(0);

    // Ships should be empty (generateGalaxy doesn't create ships, that's the route's job)
    expect(secondGenerationShips).toHaveLength(0);

    // Verify that old designs and ships are gone
    expect(secondGenerationDesigns.find((d: any) => d.id === testDesign.id)).toBeUndefined();
    expect(secondGenerationShips.find((s: any) => s.id === testShip.id)).toBeUndefined();
  });

  describe('advanced_empire mode', () => {
    it('creates five owned medium terran planets in three clustered systems per player', async () => {
      await generateGalaxy(10, 2, undefined, undefined, 'average', 5, {
        mode: 'advanced_empire',
      });

      const stars = await StarsRepo.getAll();
      const players = await PlayersRepo.getAll();
      expect(stars).toHaveLength(10);
      expect(players).toHaveLength(2);

      for (const player of players) {
        const planets = await PlanetsRepo.getByOwner(player.id);
        expect(planets).toHaveLength(5);

        const systemIds = [...new Set(planets.map((planet) => planet.star_id))];
        expect(systemIds).toHaveLength(3);
        const countsPerSystem = systemIds
          .map((starId) => planets.filter((planet) => planet.star_id === starId).length)
          .sort((a, b) => a - b);
        expect(countsPerSystem).toEqual([1, 2, 2]);

        expect(planets.every((planet) => planet.size === 'medium')).toBe(true);
        expect(planets.every((planet) => planet.environment === 'terran')).toBe(true);
        expect(planets.filter((planet) => planet.special === 'ultra-rich')).toHaveLength(1);
        expect(planets.filter((planet) => planet.special === 'inspiring')).toHaveLength(1);
        expect(planets.filter((planet) => planet.special === 'none')).toHaveLength(3);
        expect(planets.some((planet) => planet.name === player.homeworld_name)).toBe(true);

        for (const planet of planets) {
          expect(planet.max_pop).toBe(9.6);
          expect(planet.population).toBe(planet.max_pop);
          expect(planet.industry).toBeCloseTo(planet.max_pop * player.industry_per_capita, 5);
        }

        for (const starId of systemIds) {
          const systemPlanets = await PlanetsRepo.getByStarId(starId);
          const definedPlanets = planets.filter((planet) => planet.star_id === starId);
          expect(systemPlanets.length).toBeGreaterThan(definedPlanets.length);
          expect(
            systemPlanets.some((planet) => planet.owner_id === null && planet.star_id === starId)
          ).toBe(true);
        }

        const ownedStars = stars.filter((star) => systemIds.includes(star.id));
        expect(ownedStars).toHaveLength(3);
        expect(
          ownedStars.every((star) => ADVANCED_EMPIRE.startingStarTypes.includes(star.type))
        ).toBe(true);

        const distances: number[] = [];
        for (let i = 0; i < ownedStars.length; i++) {
          for (let j = i + 1; j < ownedStars.length; j++) {
            distances.push(
              Math.hypot(ownedStars[i].x - ownedStars[j].x, ownedStars[i].y - ownedStars[j].y)
            );
          }
        }
        distances.sort((a, b) => a - b);
        expect(distances[0]).toBeGreaterThan(0);
        expect(distances[1]).toBeGreaterThan(distances[0]);
        expect(distances[2]).toBeGreaterThan(distances[1]);
        expect(distances[2]).toBeLessThan(0.2);
      }
    });

    it('rejects advanced galaxies without enough stars for all clusters', async () => {
      await expect(
        generateGalaxy(5, 2, undefined, undefined, 'average', 5, {
          mode: 'advanced_empire',
        })
      ).rejects.toThrow(/at least 6 stars/);
    });
  });
});
