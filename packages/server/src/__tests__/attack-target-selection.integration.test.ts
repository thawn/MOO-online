/**
 * Integration tests for per-player attack target selection.
 *
 * Scenario: a star system is shared by a player at war (P2) and a NAP+
 * partner (P3). Attacking the system must only engage selected targets;
 * unselected players keep their treaties and ships untouched.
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

vi.mock('../ai/strategies.js', () => ({
  resolveStrategy: () => ({ chooseActions: async () => [] }),
}));

import {
  buildApp,
  PlayersRepo,
  StarsRepo,
  PlanetsRepo,
  ShipsRepo,
  ShipDesignsRepo,
} from './integrationFixtures.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';

async function setupSharedSystem() {
  await PlayersRepo.createPlayers(3);
  await ShipDesignsRepo.copyDefaultsForPlayer(1);
  await ShipDesignsRepo.copyDefaultsForPlayer(2);
  await ShipDesignsRepo.copyDefaultsForPlayer(3);

  const [homeStar, sharedStar] = await StarsRepo.insertMany([
    {
      type: 'yellow',
      name: 'Sol',
      x: 0.1,
      y: 0.1,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
    {
      type: 'yellow',
      name: 'Contested',
      x: 0.12,
      y: 0.12,
      deployment_target_star_id: null,
      defend_only_owners: '',
    },
  ]);

  await PlanetsRepo.insertMany([
    {
      star_id: homeStar.id,
      name: 'Earth',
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
      star_id: sharedStar.id,
      name: 'P2World',
      environment: 'terran',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: 2,
      population: 2,
      industry: 50,
      troops: 0,
    },
    {
      star_id: sharedStar.id,
      name: 'P3World',
      environment: 'terran',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: 3,
      population: 2,
      industry: 50,
      troops: 0,
    },
  ]);

  // P1 at war with P2; P1 and P3 have a NAP; P2 and P3 also have a NAP.
  await TreatiesRepo.createOrReplace(1, 2, 'war', 1, 1);
  await TreatiesRepo.createOrReplace(1, 3, 'non_aggression', 1, 1);
  await TreatiesRepo.createOrReplace(2, 3, 'non_aggression', 1, 1);
  await DiplomaticStatesRepo.modifyStanding(1, 3, 50);
  await DiplomaticStatesRepo.modifyStanding(3, 1, 50);

  return { homeStar, sharedStar };
}

async function insertDestroyer(playerId: number, starId: number, hp = 60): Promise<number> {
  const design = (await ShipDesignsRepo.getForPlayer(playerId)).find(
    (d) => d.name === 'Destroyer'
  )!;
  const ship = await ShipsRepo.insert({
    name: `P${playerId} Destroyer`,
    owner_id: playerId,
    design_id: design.id,
    location_type: 'star',
    location_id: starId,
    dest_star_id: null,
    transit_progress: 0,
    hp,
    max_hp: hp,
    is_retreating: false,
    fleet_id: null,
    origin_x: null,
    origin_y: null,
  });
  return ship.id;
}

describe('attack target selection', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
  });

  afterEach(async () => {
    await app.close();
    await currentPool.close();
  });

  describe('POST /api/move_ship target_owner_ids', () => {
    it('breaks only selected NAP treaties and stores target order', async () => {
      const { homeStar, sharedStar } = await setupSharedSystem();
      const shipId = await insertDestroyer(1, homeStar.id);

      const res = await app.inject({
        method: 'POST',
        url: '/api/move_ship',
        payload: {
          currentPlayer: 1,
          ship_id: shipId,
          dest_star_id: sharedStar.id,
          target_owner_ids: [2],
        },
      });
      expect(res.statusCode).toBe(200);

      expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('war');
      expect((await TreatiesRepo.getPlayerTreaty(1, 3))?.treatyType).toBe('non_aggression');
      const ship = await ShipsRepo.getById(shipId);
      expect(ship?.attack_targets).toBe('2');
    });

    it('breaks the NAP when that partner is explicitly selected', async () => {
      const { homeStar, sharedStar } = await setupSharedSystem();
      const shipId = await insertDestroyer(1, homeStar.id);

      const res = await app.inject({
        method: 'POST',
        url: '/api/move_ship',
        payload: {
          currentPlayer: 1,
          ship_id: shipId,
          dest_star_id: sharedStar.id,
          target_owner_ids: [3],
        },
      });
      expect(res.statusCode).toBe(200);
      expect(await TreatiesRepo.getPlayerTreaty(1, 3)).toBeNull();
      const ship = await ShipsRepo.getById(shipId);
      expect(ship?.attack_targets).toBe('3');
    });

    it('returns 409 with present and protected owners when targets are unspecified', async () => {
      const { homeStar, sharedStar } = await setupSharedSystem();
      const shipId = await insertDestroyer(1, homeStar.id);

      const res = await app.inject({
        method: 'POST',
        url: '/api/move_ship',
        payload: { currentPlayer: 1, ship_id: shipId, dest_star_id: sharedStar.id },
      });
      expect(res.statusCode).toBe(409);
      expect(res.json().treaty_conflict).toEqual({
        target_star_id: sharedStar.id,
        present_owner_ids: [2, 3],
        protected_owner_ids: [3],
      });
      expect((await TreatiesRepo.getPlayerTreaty(1, 3))?.treatyType).toBe('non_aggression');
    });

    it('rejects target owners not present at the destination star', async () => {
      const { homeStar, sharedStar } = await setupSharedSystem();
      const shipId = await insertDestroyer(1, homeStar.id);

      const res = await app.inject({
        method: 'POST',
        url: '/api/move_ship',
        payload: {
          currentPlayer: 1,
          ship_id: shipId,
          dest_star_id: sharedStar.id,
          target_owner_ids: [9],
        },
      });
      expect(res.statusCode).toBe(400);
      expect((await TreatiesRepo.getPlayerTreaty(1, 3))?.treatyType).toBe('non_aggression');
    });

    it('allows explicit empty targets without breaking treaties', async () => {
      const { homeStar, sharedStar } = await setupSharedSystem();
      const shipId = await insertDestroyer(1, homeStar.id);

      const res = await app.inject({
        method: 'POST',
        url: '/api/move_ship',
        payload: {
          currentPlayer: 1,
          ship_id: shipId,
          dest_star_id: sharedStar.id,
          target_owner_ids: [],
        },
      });
      expect(res.statusCode).toBe(200);
      expect((await ShipsRepo.getById(shipId))?.attack_targets).toBe('');
      expect((await TreatiesRepo.getPlayerTreaty(1, 3))?.treatyType).toBe('non_aggression');
    });
  });

  describe('POST /api/set_attack_targets', () => {
    it('sets explicit empty order without breaking treaties', async () => {
      const { sharedStar } = await setupSharedSystem();
      const shipId = await insertDestroyer(1, sharedStar.id);

      const res = await app.inject({
        method: 'POST',
        url: '/api/set_attack_targets',
        payload: { currentPlayer: 1, star_id: sharedStar.id, opponent_ids: [] },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().ships_updated).toBe(1);
      expect((await ShipsRepo.getById(shipId))?.attack_targets).toBe('');
      expect((await TreatiesRepo.getPlayerTreaty(1, 3))?.treatyType).toBe('non_aggression');
    });

    it('updates inbound transit ships heading to the star', async () => {
      const { homeStar, sharedStar } = await setupSharedSystem();
      const design = (await ShipDesignsRepo.getForPlayer(1)).find((d) => d.name === 'Destroyer')!;
      const transitShip = await ShipsRepo.insert({
        name: 'P1 Inbound',
        owner_id: 1,
        design_id: design.id,
        location_type: 'transit',
        location_id: homeStar.id,
        dest_star_id: sharedStar.id,
        transit_progress: 0.5,
        hp: 60,
        max_hp: 60,
        is_retreating: false,
        fleet_id: null,
        origin_x: null,
        origin_y: null,
      });

      const res = await app.inject({
        method: 'POST',
        url: '/api/set_attack_targets',
        payload: { currentPlayer: 1, star_id: sharedStar.id, opponent_ids: [2] },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().ships_updated).toBe(1);
      expect((await ShipsRepo.getById(transitShip.id))?.attack_targets).toBe('2');
    });

    it('rejects targets not present at the star', async () => {
      const { sharedStar } = await setupSharedSystem();
      await insertDestroyer(1, sharedStar.id);
      const res = await app.inject({
        method: 'POST',
        url: '/api/set_attack_targets',
        payload: { currentPlayer: 1, star_id: sharedStar.id, opponent_ids: [9] },
      });
      expect(res.statusCode).toBe(400);
    });
  });

  describe('next_turn combat with explicit targets', () => {
    it('attacks only the selected war opponent and spares the NAP partner', async () => {
      const { sharedStar } = await setupSharedSystem();
      const p1ShipId = await insertDestroyer(1, sharedStar.id, 1000);
      const p2ShipId = await insertDestroyer(2, sharedStar.id);
      const p3ShipId = await insertDestroyer(3, sharedStar.id);

      const targetRes = await app.inject({
        method: 'POST',
        url: '/api/set_attack_targets',
        payload: { currentPlayer: 1, star_id: sharedStar.id, opponent_ids: [2] },
      });
      expect(targetRes.statusCode).toBe(200);

      const res = await app.inject({
        method: 'POST',
        url: '/api/next_turn',
        payload: { currentPlayer: 1 },
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      const battles = (body.battles ?? []).filter((b: any) => !b.battleType);
      const p1Battles = battles.filter(
        (b: any) => b.attackerOwnerId === 1 || b.defenderOwnerId === 1
      );
      const opponents = p1Battles.map((b: any) =>
        b.attackerOwnerId === 1 ? b.defenderOwnerId : b.attackerOwnerId
      );
      expect(opponents).toContain(2);
      expect(opponents).not.toContain(3);

      expect((await TreatiesRepo.getPlayerTreaty(1, 3))?.treatyType).toBe('non_aggression');
      const p3Ship = await ShipsRepo.getById(p3ShipId);
      expect(p3Ship?.hp).toBe(60);
      expect(await ShipsRepo.getById(p1ShipId)).not.toBeNull();
      expect(p2ShipId).toBeGreaterThan(0);
    });

    it('spares an unselected at-war player when attacking a NAP partner', async () => {
      const { sharedStar } = await setupSharedSystem();
      await insertDestroyer(1, sharedStar.id, 1000);
      const p2ShipId = await insertDestroyer(2, sharedStar.id);
      const p3ShipId = await insertDestroyer(3, sharedStar.id);

      const targetRes = await app.inject({
        method: 'POST',
        url: '/api/set_attack_targets',
        payload: { currentPlayer: 1, star_id: sharedStar.id, opponent_ids: [3] },
      });
      expect(targetRes.statusCode).toBe(200);
      expect(await TreatiesRepo.getPlayerTreaty(1, 3)).toBeNull();

      const res = await app.inject({
        method: 'POST',
        url: '/api/next_turn',
        payload: { currentPlayer: 1 },
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      const battles = (body.battles ?? []).filter((b: any) => !b.battleType);
      const pair12 = battles.some(
        (b: any) =>
          (b.attackerOwnerId === 1 && b.defenderOwnerId === 2) ||
          (b.attackerOwnerId === 2 && b.defenderOwnerId === 1)
      );
      const pair13 = battles.some(
        (b: any) =>
          (b.attackerOwnerId === 1 && b.defenderOwnerId === 3) ||
          (b.attackerOwnerId === 3 && b.defenderOwnerId === 1)
      );
      expect(pair13).toBe(true);
      expect(pair12).toBe(false);

      expect((await TreatiesRepo.getPlayerTreaty(1, 2))?.treatyType).toBe('war');
      const p2Ship = await ShipsRepo.getById(p2ShipId);
      expect(p2Ship?.hp).toBe(60);
      expect(p3ShipId).toBeGreaterThan(0);
    });

    it('resolves space combat before ground combat after attack order and landing', async () => {
      const { sharedStar } = await setupSharedSystem();
      await insertDestroyer(1, sharedStar.id, 1000);
      await insertDestroyer(2, sharedStar.id, 5);

      const troopDesign = (await ShipDesignsRepo.getForPlayer(1)).find(
        (d) => d.name === 'Troop Transport'
      )!;
      const troopShip = await ShipsRepo.insert({
        name: 'P1 Troops',
        owner_id: 1,
        design_id: troopDesign.id,
        location_type: 'star',
        location_id: sharedStar.id,
        dest_star_id: null,
        transit_progress: 0,
        hp: 10,
        max_hp: 10,
        is_retreating: false,
        fleet_id: null,
        origin_x: null,
        origin_y: null,
      });

      const p2Planet = (await PlanetsRepo.getAll()).find(
        (p) => p.star_id === sharedStar.id && p.owner_id === 2
      )!;

      const attackRes = await app.inject({
        method: 'POST',
        url: '/api/set_attack_targets',
        payload: { currentPlayer: 1, star_id: sharedStar.id, opponent_ids: [2] },
      });
      expect(attackRes.statusCode).toBe(200);

      const landRes = await app.inject({
        method: 'POST',
        url: '/api/land_troops',
        payload: { currentPlayer: 1, dest_planet_id: p2Planet.id, ship_ids: [troopShip.id] },
      });
      expect(landRes.statusCode).toBe(200);

      const res = await app.inject({
        method: 'POST',
        url: '/api/next_turn',
        payload: { currentPlayer: 1 },
      });
      expect(res.statusCode).toBe(200);

      const updatedPlanet = await PlanetsRepo.getById(p2Planet.id);
      expect(updatedPlanet?.owner_id).toBe(1);
    });

    it('clears resolved attack orders after the turn', async () => {
      const { sharedStar } = await setupSharedSystem();
      const p1ShipId = await insertDestroyer(1, sharedStar.id, 1000);
      await app.inject({
        method: 'POST',
        url: '/api/set_attack_targets',
        payload: { currentPlayer: 1, star_id: sharedStar.id, opponent_ids: [2] },
      });
      await app.inject({
        method: 'POST',
        url: '/api/next_turn',
        payload: { currentPlayer: 1 },
      });
      expect((await ShipsRepo.getById(p1ShipId))?.attack_targets).toBeNull();
    });
  });
});
