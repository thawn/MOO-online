import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createTestDb } from './testDb.js';
import {
  seedMinimalGame,
  seedFleetGame,
  StarsRepo,
  PlanetsRepo,
  PlayersRepo,
  ShipsRepo,
  ShipDesignsRepo,
} from './integrationFixtures.js';
import { computePlayerReachableStars, validateStarInPlayerRange } from '../services/shipRange.js';

vi.mock('../db/connection.js', () => ({
  get pool() {
    return currentDb;
  },
  async resetAutoIncrement(tableName: string) {
    await currentDb.execute(`DELETE FROM sqlite_sequence WHERE name = '${tableName}'`);
  },
}));

vi.mock('../galaxy/generator.js', () => ({
  generateGalaxy: vi.fn(),
}));

let currentDb: ReturnType<typeof createTestDb>;

describe('shipRange — regression: reachable star computation', () => {
  beforeEach(async () => {
    currentDb = createTestDb();
  });

  afterEach(() => {
    currentDb.close();
  });

  describe('computePlayerReachableStars', () => {
    it('returns only close stars as reachable (within max_ship_range)', async () => {
      const { star1: closeStar, star2: farStar } = await seedMinimalGame();
      // closeStar at (0.1, 0.1) owned by P1, farStar at (0.9, 0.9), distance ~1.13

      const result = await computePlayerReachableStars(1);
      expect(result.ok).toBe(true);

      if (!result.ok) return;

      expect(result.data.reachableStarIds.has(closeStar.id)).toBe(true);
      expect(result.data.reachableStarIds.has(farStar.id)).toBe(false);
    });

    it('returns both near and far stars as reachable when range is large', async () => {
      const { star1: nearStar, star2: farStar } = await seedMinimalGame();

      // Bump max_ship_range to cover entire galaxy
      await PlayersRepo.updateColumnForOwner(1, 1, 'max_ship_range', 2);

      const result = await computePlayerReachableStars(1);
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.data.reachableStarIds.has(nearStar.id)).toBe(true);
      expect(result.data.reachableStarIds.has(farStar.id)).toBe(true);
    });

    it('returns empty set when player owns no planets', async () => {
      await PlayersRepo.createPlayers(1);
      await StarsRepo.insertMany([
        {
          type: 'yellow',
          name: 'Sol',
          x: 0.5,
          y: 0.5,
          deployment_target_star_id: null,
          defend_only_owners: '',
        },
      ]);

      const result = await computePlayerReachableStars(1);
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.data.ownedStarIds.length).toBe(0);
      expect(result.data.reachableStarIds.size).toBe(0);
    });

    it('returns 404 for unknown player', async () => {
      const result = await computePlayerReachableStars(999);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.status).toBe(404);
    });

    it('excludes blockaded stars when excludeBlockadedStars is true', async () => {
      const { star1 } = await seedFleetGame();

      // Create a second player with a blockade ship at star1
      await ShipDesignsRepo.copyDefaultsForPlayer(2);
      const p2Design = await ShipDesignsRepo.create('P2 Cruiser', 'small', ['weapon_laser'], 2);
      await ShipsRepo.insert({
        name: 'P2 Blockader',
        owner_id: 2,
        design_id: p2Design.id,
        location_type: 'star',
        location_id: star1.id,
        dest_star_id: null,
        transit_progress: 0,
        hp: 20,
        max_hp: 20,
        is_retreating: false,
        fleet_id: null,
        origin_x: null,
        origin_y: null,
        is_blockading: true,
      });

      // Without blockade exclusion, star1 is included in owned stars
      const noExclude = await computePlayerReachableStars(1);
      expect(noExclude.ok).toBe(true);
      if (noExclude.ok) {
        expect(noExclude.data.ownedStarIds).toContain(star1.id);
      }

      // With blockade exclusion, star1 is excluded
      const withExclude = await computePlayerReachableStars(1, { excludeBlockadedStars: true });
      expect(withExclude.ok).toBe(true);
      if (withExclude.ok) {
        expect(withExclude.data.excludedStarIds).toBeDefined();
        expect(withExclude.data.excludedStarIds!.has(star1.id)).toBe(true);
      }
    });
  });

  describe('validateStarInPlayerRange', () => {
    it('returns ok for a star within range', async () => {
      const { star1: _star1 } = await seedMinimalGame();
      const [closeStar] = await StarsRepo.insertMany([
        {
          type: 'yellow',
          name: 'Close',
          x: 0.14,
          y: 0.14,
          deployment_target_star_id: null,
          defend_only_owners: '',
        },
      ]);

      const result = await validateStarInPlayerRange(1, closeStar.id);
      expect(result.ok).toBe(true);
    });

    it('returns fail for a star beyond range', async () => {
      const { star2 } = await seedMinimalGame();
      // star2 at (0.9, 0.9), far beyond default 0.1 range

      const result = await validateStarInPlayerRange(1, star2.id);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.status).toBe(400);
        expect(result.message).toMatch(/beyond maximum ship range/i);
      }
    });

    it('regression: deployment target is limited by max_ship_range', async () => {
      // Regression: before the fix, any star could be set as a deployment
      // target regardless of range.  Pin down the behavior at the service layer.
      const { star2: farStar } = await seedMinimalGame();
      // farStar at (0.9, 0.9) is ~1.13 from player's star at (0.1, 0.1)

      const result = await validateStarInPlayerRange(1, farStar.id);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.status).toBe(400);
        expect(result.message).toMatch(/beyond maximum ship range/i);
      }

      // When range is expanded, the same star is accepted.
      await PlayersRepo.updateColumnForOwner(1, 1, 'max_ship_range', 2);
      const expandedResult = await validateStarInPlayerRange(1, farStar.id);
      expect(expandedResult.ok).toBe(true);
    });

    it('regression: change-all deployment target is limited by max_ship_range', async () => {
      const { star2: farStar } = await seedMinimalGame();

      const [nearStar] = await StarsRepo.insertMany([
        {
          type: 'yellow',
          name: 'Close',
          x: 0.14,
          y: 0.14,
          deployment_target_star_id: null,
          defend_only_owners: '',
        },
      ]);

      await PlanetsRepo.insertMany([
        {
          star_id: nearStar.id,
          name: 'Close-1',
          environment: 'terran',
          size: 'medium',
          special: 'none',
          max_pop: 9.6,
          owner_id: 1,
          population: 2,
          industry: 50,
          troops: 0,
        },
      ]);

      // nearStar is within range → ok
      const nearResult = await validateStarInPlayerRange(1, nearStar.id);
      expect(nearResult.ok).toBe(true);

      // farStar is beyond range → fail
      const farResult = await validateStarInPlayerRange(1, farStar.id);
      expect(farResult.ok).toBe(false);
      if (!farResult.ok) {
        expect(farResult.status).toBe(400);
        expect(farResult.message).toMatch(/beyond maximum ship range/i);
      }
    });
  });
});
