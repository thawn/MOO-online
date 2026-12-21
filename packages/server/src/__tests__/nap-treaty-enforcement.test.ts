/**
 * Integration tests for NAG+ treaty enforcement on hostile actions.
 *
 * Verifies that when a non_aggression (or higher) treaty is active:
 * - POST /api/move_ship is rejected (403) without ignore_treaty
 * - POST /api/move_ship succeeds with ignore_treaty: true (treaty auto-broken)
 * - POST /api/land_troops is rejected (403) without ignore_treaty
 * - POST /api/land_troops succeeds with ignore_treaty: true (treaty auto-broken)
 * - Deployment targets do not break treaties; armed ship builds require authorization.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';

let currentPool: ReturnType<typeof createTestDb>;

vi.mock('../db/connection.js', () => ({
  get pool() {
    return currentPool;
  },
  async resetAutoIncrement(tableName: string) {
    await currentPool.execute(`DELETE FROM sqlite_sequence WHERE name = '${tableName}'`);
  },
}));

vi.mock('../galaxy/generator.js', () => ({
  generateGalaxy: vi.fn(),
}));

import {
  buildApp,
  StarsRepo,
  ShipsRepo,
  ShipDesignsRepo,
  PlanetsRepo,
  PlayersRepo,
  ShipBuildQueueRepo,
} from './integrationFixtures.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';

// ================================================================
// Helpers
// ================================================================

/** Insert two stars connected enough for ship movement range. */
async function insertStars() {
  const [p1Star, p2Star] = await StarsRepo.insertMany([
    {
      type: 'yellow',
      name: 'Alpha',
      x: 0.1,
      y: 0.1,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
    {
      type: 'yellow',
      name: 'Beta',
      x: 0.12,
      y: 0.12,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
  ]);
  return { p1Star, p2Star };
}

/** Create an unarmed ship (Scout, FTL but no weapons) for the given player at the given star. */
async function insertScout(playerId: number, starId: number) {
  const designs = await ShipDesignsRepo.getForPlayer(playerId);
  const scoutDesign = designs.find((d) => d.name === 'Scout')!;
  return ShipsRepo.insert({
    name: 'Scout',
    owner_id: playerId,
    design_id: scoutDesign.id,
    location_type: 'star',
    location_id: starId,
    dest_star_id: null,
    transit_progress: 0,
    hp: 20,
    max_hp: 20,
    is_retreating: false,
    fleet_id: null,
    origin_x: null,
    origin_y: null,
  });
}

/** Create an armed Destroyer for the given player (has FTL + weapons). */
async function insertDestroyer(playerId: number, starId: number) {
  const designs = await ShipDesignsRepo.getForPlayer(playerId);
  const destroyerDesign = designs.find((d) => d.name === 'Destroyer')!;
  return ShipsRepo.insert({
    name: 'Destroyer',
    owner_id: playerId,
    design_id: destroyerDesign.id,
    location_type: 'star',
    location_id: starId,
    dest_star_id: null,
    transit_progress: 0,
    hp: 50,
    max_hp: 50,
    is_retreating: false,
    fleet_id: null,
    origin_x: null,
    origin_y: null,
  });
}

/** Set up NAG treaty between player 1 and 2. */
async function setupNag() {
  await DiplomaticStatesRepo.ensureExists(1, 2);
  await DiplomaticStatesRepo.modifyStanding(1, 2, 50);
  await DiplomaticStatesRepo.ensureExists(2, 1);
  await DiplomaticStatesRepo.modifyStanding(2, 1, 50);
  await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 1, 1);
}

// ================================================================
// Tests
// ================================================================

describe('NAG+ treaty enforcement', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let p1StarId: number;
  let p2StarId: number;
  let p2PlanetId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await PlayersRepo.createPlayers(2);
    await ShipDesignsRepo.copyDefaultsForPlayer(1);
    await ShipDesignsRepo.copyDefaultsForPlayer(2);

    const { p1Star, p2Star } = await insertStars();
    p1StarId = p1Star.id;
    p2StarId = p2Star.id;

    // P1 owns planet at Alpha, P2 owns planet at Beta
    await PlanetsRepo.insertMany([
      {
        star_id: p1StarId,
        name: 'Home',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: 1,
        population: 2,
        industry: 50,
        troops: 0,
      },
      {
        star_id: p2StarId,
        name: 'Alpha',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: 2,
        population: 2,
        industry: 50,
        troops: 0,
      },
    ]);
    const p2Planets = await PlanetsRepo.getByStarId(p2StarId);
    p2PlanetId = p2Planets[0].id;

    await setupNag();
  });

  afterEach(async () => {
    await app.close();
    await currentPool.close();
  });

  describe('POST /api/move_ship', () => {
    it('returns 409 target conflict when moving armed ship into NAG+ opponent star without targets', async () => {
      const ship = await insertDestroyer(1, p1StarId);
      const res = await app.inject({
        method: 'POST',
        url: '/api/move_ship',
        payload: { currentPlayer: 1, ship_id: ship.id, dest_star_id: p2StarId },
      });
      expect(res.statusCode).toBe(409);
      expect(res.json().message).toMatch(/non-aggression pact/i);
      expect(res.json().treaty_conflict).toEqual({
        target_star_id: p2StarId,
        present_owner_ids: [2],
        protected_owner_ids: [2],
      });
    });

    it('allows moving unarmed ship through NAG+ star', async () => {
      const ship = await insertScout(1, p1StarId);
      const res = await app.inject({
        method: 'POST',
        url: '/api/move_ship',
        payload: { currentPlayer: 1, ship_id: ship.id, dest_star_id: p2StarId },
      });
      expect(res.statusCode).toBe(200);
      const treaty = await TreatiesRepo.getPlayerTreaty(1, 2);
      expect(treaty?.treatyType).toBe('non_aggression');
    });

    it('allows moving armed ship with ignore_treaty=true', async () => {
      const ship = await insertDestroyer(1, p1StarId);
      const res = await app.inject({
        method: 'POST',
        url: '/api/move_ship',
        payload: {
          currentPlayer: 1,
          ship_id: ship.id,
          dest_star_id: p2StarId,
          ignore_treaty: true,
        },
      });
      expect(res.statusCode).toBe(200);
      // Verify treaty was broken
      const treaty = await TreatiesRepo.getPlayerTreaty(1, 2);
      expect(treaty).toBeNull();
    });
  });

  describe('POST /api/land_troops', () => {
    it('rejects invasion under NAG+ pact (403)', async () => {
      const troopDesign = await ShipDesignsRepo.create('Troop', 'tiny', ['troop_pod'], 1);
      const troopShip = await ShipsRepo.insert({
        name: 'Troop',
        owner_id: 1,
        design_id: troopDesign.id,
        location_type: 'star',
        location_id: p2StarId,
        dest_star_id: null,
        transit_progress: 0,
        hp: 10,
        max_hp: 10,
        is_retreating: false,
        fleet_id: null,
        origin_x: null,
        origin_y: null,
      });

      const res = await app.inject({
        method: 'POST',
        url: '/api/land_troops',
        payload: { currentPlayer: 1, ship_ids: [troopShip.id], dest_planet_id: p2PlanetId },
      });
      expect(res.statusCode).toBe(403);
      expect(res.json().message).toMatch(/non-aggression pact/i);
    });

    it('allows invasion with ignore_treaty=true', async () => {
      const troopDesign = await ShipDesignsRepo.create('Troop', 'tiny', ['troop_pod'], 1);
      const troopShip = await ShipsRepo.insert({
        name: 'Troop',
        owner_id: 1,
        design_id: troopDesign.id,
        location_type: 'star',
        location_id: p2StarId,
        dest_star_id: null,
        transit_progress: 0,
        hp: 10,
        max_hp: 10,
        is_retreating: false,
        fleet_id: null,
        origin_x: null,
        origin_y: null,
      });

      // Ensure defender has no combat ships at the star
      const res = await app.inject({
        method: 'POST',
        url: '/api/land_troops',
        payload: {
          currentPlayer: 1,
          ship_ids: [troopShip.id],
          dest_planet_id: p2PlanetId,
          ignore_treaty: true,
        },
      });
      expect(res.statusCode).toBe(200);
      // Verify treaty was broken
      const treaty = await TreatiesRepo.getPlayerTreaty(1, 2);
      expect(treaty).toBeNull();
    });
  });

  describe('POST /api/set_deployment_target', () => {
    it('sets a protected deployment target without breaking the pact', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/set_deployment_target',
        payload: { currentPlayer: 1, star_id: p1StarId, target_star_id: p2StarId },
      });
      expect(res.statusCode).toBe(200);
      expect(
        (await StarsRepo.getAll()).find((s) => s.id === p1StarId)?.deployment_target_star_id
      ).toBe(p2StarId);
      expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('non_aggression');
    });

    it('changes all targets without breaking the pact', async () => {
      const [from] = await StarsRepo.insertMany([
        {
          type: 'yellow',
          name: 'Relay',
          x: 0.11,
          y: 0.1,
          deployment_target_star_id: null,
          defend_only_owners: '',
        },
      ]);
      await StarsRepo.updateColumn(p1StarId, 'deployment_target_star_id', from.id);
      const res = await app.inject({
        method: 'POST',
        url: '/api/change_all_deployment_targets',
        payload: { currentPlayer: 1, fromStarId: from.id, targetStarId: p2StarId },
      });
      expect(res.statusCode).toBe(200);
      expect(
        (await StarsRepo.getAll()).find((s) => s.id === p1StarId)?.deployment_target_star_id
      ).toBe(p2StarId);
      expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('non_aggression');
    });
  });

  describe('POST /api/build_ship', () => {
    it('queues an armed FTL ship non-attacking by default for a protected target', async () => {
      await StarsRepo.updateColumn(p1StarId, 'deployment_target_star_id', p2StarId);
      const design = (await ShipDesignsRepo.getForPlayer(1)).find((d) => d.name === 'Destroyer')!;
      const payload = { currentPlayer: 1, star_id: p1StarId, design_id: design.id };
      const res = await app.inject({ method: 'POST', url: '/api/build_ship', payload });
      expect(res.statusCode).toBe(200);
      expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('non_aggression');

      const noAttack = await app.inject({
        method: 'POST',
        url: '/api/build_ship',
        payload: { ...payload, target_owner_ids: [] },
      });
      expect(noAttack.statusCode).toBe(200);
      expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('non_aggression');
      const accepted = await app.inject({
        method: 'POST',
        url: '/api/build_ship',
        payload: {
          ...payload,
          target_owner_ids: [2],
        },
      });
      expect(accepted.statusCode).toBe(200);
      expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toBeNull();
    });

    it('queues unarmed or non-FTL designs without breaking the pact', async () => {
      await StarsRepo.updateColumn(p1StarId, 'deployment_target_star_id', p2StarId);
      const scout = (await ShipDesignsRepo.getForPlayer(1)).find((d) => d.name === 'Scout')!;
      const defense = await ShipDesignsRepo.create('Defense', 'tiny', ['weapon_laser'], 1);
      for (const design of [scout, defense]) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/build_ship',
          payload: { currentPlayer: 1, star_id: p1StarId, design_id: design.id },
        });
        expect(res.statusCode).toBe(200);
      }
      expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('non_aggression');
    });

    describe('POST /api/repeat_queue_item', () => {
      it('repeats an armed ship non-attacking by default after the target changes', async () => {
        const design = (await ShipDesignsRepo.getForPlayer(1)).find((d) => d.name === 'Destroyer')!;
        const [planet] = await PlanetsRepo.getByOwner(1);
        await ShipBuildQueueRepo.enqueue(planet.id, design.id);
        await StarsRepo.updateColumn(p1StarId, 'deployment_target_star_id', p2StarId);
        const payload = { currentPlayer: 1, star_id: p1StarId };
        const res = await app.inject({ method: 'POST', url: '/api/repeat_queue_item', payload });
        expect(res.statusCode).toBe(200);
        expect(await ShipBuildQueueRepo.getByPlanet(planet.id)).toHaveLength(2);
        expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('non_aggression');
      });

      it('repeats an armed ship and breaks the pact when targets are explicitly selected', async () => {
        const design = (await ShipDesignsRepo.getForPlayer(1)).find((d) => d.name === 'Destroyer')!;
        const [planet] = await PlanetsRepo.getByOwner(1);
        await ShipBuildQueueRepo.enqueue(planet.id, design.id);
        await StarsRepo.updateColumn(p1StarId, 'deployment_target_star_id', p2StarId);
        const res = await app.inject({
          method: 'POST',
          url: '/api/repeat_queue_item',
          payload: { currentPlayer: 1, star_id: p1StarId, target_owner_ids: [2] },
        });
        expect(res.statusCode).toBe(200);
        expect(await ShipBuildQueueRepo.getByPlanet(planet.id)).toHaveLength(2);
        expect(await TreatiesRepo.getPlayerTreaty(1, 2)).toBeNull();
      });

      it('repeats an unarmed ship without breaking the pact', async () => {
        const design = (await ShipDesignsRepo.getForPlayer(1)).find((d) => d.name === 'Scout')!;
        const [planet] = await PlanetsRepo.getByOwner(1);
        await ShipBuildQueueRepo.enqueue(planet.id, design.id);
        await StarsRepo.updateColumn(p1StarId, 'deployment_target_star_id', p2StarId);
        const res = await app.inject({
          method: 'POST',
          url: '/api/repeat_queue_item',
          payload: { currentPlayer: 1, star_id: p1StarId },
        });
        expect(res.statusCode).toBe(200);
        expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('non_aggression');
      });
    });
  });
});
