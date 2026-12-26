import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import {
  ADVANCED_CRUISER_DESIGN,
  TECH_CATEGORIES,
  calculatePlanetStats,
  computeMinEcoPct,
  computeTechBonuses,
  type GalaxyMode,
} from '@mooo/shared';

let currentPool: ReturnType<typeof createTestDb>;

vi.mock('../db/connection.js', () => ({
  get pool() {
    return currentPool;
  },
  async resetAutoIncrement(tableName: string) {
    await currentPool.execute(`DELETE FROM sqlite_sequence WHERE name = '${tableName}'`);
  },
}));

vi.mock('sharp', () => ({
  default: () => ({
    ensureAlpha: () => ({
      raw: () => ({
        toBuffer: () => Promise.reject(new Error('no image')),
      }),
    }),
  }),
}));

import {
  buildMinimalApp,
  PlanetsRepo,
  PlayersRepo,
  ShipsRepo,
  ShipDesignsRepo,
} from './integrationFixtures.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { PlayerResearchAllocationRepo } from '../db/repositories/PlayerResearchAllocationRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { ExploredStarsRepo } from '../db/repositories/ExploredStarsRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';

describe('POST /api/new_galaxy with mode=advanced_empire', () => {
  let app: Awaited<ReturnType<typeof buildMinimalApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildMinimalApp();
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  async function createAdvancedGalaxy() {
    const res = await app.inject({
      method: 'POST',
      url: '/api/new_galaxy',
      payload: {
        currentPlayer: 1,
        num_players: 2,
        num_stars: 10,
        mode: 'advanced_empire' as GalaxyMode,
      },
    });
    expect(res.statusCode, res.body).toBe(200);
    return res;
  }

  it('gives every player the advanced planets, research, and fleet', async () => {
    const res = await createAdvancedGalaxy();
    const body = res.json();
    expect(Object.keys(body.planets.owned)).toHaveLength(5);

    const players = await PlayersRepo.getAll();
    expect(players).toHaveLength(2);
    const allTechs = await TechRepo.getAll();
    const expectedTechIds = new Set(
      allTechs.filter((tech) => tech.level <= 3).map((tech) => tech.id)
    );
    const planetSpecials = await GameConfigRepo.getPlanetSpecialBonuses();
    const techBonuses = computeTechBonuses(allTechs.filter((tech) => expectedTechIds.has(tech.id)));

    for (const player of players) {
      const planets = await PlanetsRepo.getByOwner(player.id);
      expect(planets).toHaveLength(5);
      const systemIds = [...new Set(planets.map((planet) => planet.star_id))];
      expect(systemIds).toHaveLength(3);
      expect(
        systemIds
          .map((starId) => planets.filter((planet) => planet.star_id === starId).length)
          .sort((a, b) => a - b)
      ).toEqual([1, 2, 2]);
      expect(planets.every((planet) => planet.size === 'medium')).toBe(true);
      expect(planets.every((planet) => planet.environment === 'terran')).toBe(true);
      expect(planets.filter((planet) => planet.special === 'ultra-rich')).toHaveLength(1);
      expect(planets.filter((planet) => planet.special === 'inspiring')).toHaveLength(1);
      expect(planets.every((planet) => planet.population === planet.max_pop)).toBe(true);
      for (const planet of planets) {
        expect(planet.industry).toBeCloseTo(planet.max_pop * player.industry_per_capita, 5);
        const stats = calculatePlanetStats(planet, player, planetSpecials, techBonuses);
        const expectedMinEco = Math.min(100, Math.max(0, computeMinEcoPct(stats)));
        const inspired = planet.special
          .split(',')
          .map((special) => special.trim())
          .includes('inspiring');
        expect(planet.ecoResources).toBeCloseTo(expectedMinEco, 6);
        expect(planet.defenseResources).toBe(0);
        expect(planet.industryResources).toBe(0);
        expect(
          planet.shipResources +
            planet.defenseResources +
            planet.industryResources +
            planet.ecoResources +
            planet.researchResources
        ).toBeCloseTo(100, 6);
        if (inspired) {
          expect(planet.focus).toBe('researchResources');
          expect(planet.researchResources).toBeCloseTo(100 - expectedMinEco, 6);
          expect(planet.shipResources).toBe(0);
        } else {
          expect(planet.focus).toBe('shipResources');
          expect(planet.shipResources).toBeCloseTo(100 - expectedMinEco, 6);
          expect(planet.researchResources).toBe(0);
        }
      }
      expect(planets.every((planet) => planet.defense === 1)).toBe(true);
      expect(player.industry_per_capita).toBe(20);
      for (const starId of systemIds) {
        const systemPlanets = await PlanetsRepo.getByStarId(starId);
        expect(systemPlanets.length).toBeGreaterThan(
          planets.filter((planet) => planet.star_id === starId).length
        );
      }

      const explored = await ExploredStarsRepo.getByPlayer(player.id);
      expect(new Set(explored)).toEqual(new Set(systemIds));

      const techIds = await PlayerTechsRepo.getPlayerTechs(player.id);
      expect(new Set(techIds)).toEqual(expectedTechIds);
      const currentLevels = await PlayerResearchAllocationRepo.getCurrentTechLevels(player.id);
      const progress = await PlayerResearchAllocationRepo.getPlayerProgress(player.id);
      for (const category of TECH_CATEGORIES) {
        expect(currentLevels[category]).toBe(4);
        expect(progress[category]).toBe(0);
      }

      const designs = await ShipDesignsRepo.getForPlayer(player.id);
      const cruiser = designs.find((design) => design.name === ADVANCED_CRUISER_DESIGN.name);
      expect(cruiser).toBeDefined();
      expect(cruiser?.hull_size).toBe(ADVANCED_CRUISER_DESIGN.hullSize);
      expect(cruiser?.components).toEqual([...ADVANCED_CRUISER_DESIGN.components]);

      const ships = await ShipsRepo.getByOwner(player.id);
      expect(ships).toHaveLength(5);
      expect(ships.filter((ship) => ship.name === 'Scout')).toHaveLength(3);
      expect(ships.filter((ship) => ship.name === 'Colony Ship')).toHaveLength(1);
      const cruisers = ships.filter((ship) => ship.name === ADVANCED_CRUISER_DESIGN.name);
      expect(cruisers).toHaveLength(1);
      expect(cruisers[0].design_id).toBe(cruiser?.id);

      const homePlanet = planets.find((planet) => planet.name === player.homeworld_name);
      expect(homePlanet).toBeDefined();
      expect(
        ships.every(
          (ship) => ship.location_type === 'star' && ship.location_id === homePlanet?.star_id
        )
      ).toBe(true);
    }
  });

  it('keeps standard galaxies on the standard starting setup', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/new_galaxy',
      payload: { currentPlayer: 1, num_players: 2, num_stars: 10 },
    });
    expect(res.statusCode).toBe(200);

    const players = await PlayersRepo.getAll();
    for (const player of players) {
      const planets = await PlanetsRepo.getByOwner(player.id);
      expect(planets).toHaveLength(1);
      expect(planets[0].population).toBe(2);
      expect(planets[0].industry).toBe(20);
      const ships = await ShipsRepo.getByOwner(player.id);
      expect(ships.filter((ship) => ship.name === 'Scout')).toHaveLength(2);
      expect(ships.filter((ship) => ship.name === 'Colony Ship')).toHaveLength(1);
      expect(ships).toHaveLength(3);
      const currentLevels = await PlayerResearchAllocationRepo.getCurrentTechLevels(player.id);
      for (const category of TECH_CATEGORIES) {
        expect(currentLevels[category]).toBe(1);
      }
    }
  });
});
