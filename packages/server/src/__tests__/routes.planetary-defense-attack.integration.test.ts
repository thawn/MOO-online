/**
 * Integration tests for planetary defense (PD) defend-only default and
 * one-turn opt-in attack orders.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import {
  buildApp,
  PlanetsRepo,
  PlayersRepo,
  ShipsRepo,
  ShipDesignsRepo,
  StarsRepo,
  BattleResultsRepo,
  PlayerResearchAllocationRepo,
} from './integrationFixtures.js';
import { parsePdAttackOrders } from '@mooo/shared';

let currentPool: ReturnType<typeof createTestDb>;

vi.mock('../db/connection.js', () => ({
  get pool() {
    return currentPool;
  },
  async resetAutoIncrement(tableName: string) {
    await currentPool.execute(`DELETE FROM sqlite_sequence WHERE name = '${tableName}'`);
  },
}));

describe('planetary defense defend-only default', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let starId: number;
  let defenderPlanetId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();

    await PlayersRepo.createPlayers(3, undefined, ['human', 'human', 'human']);
    for (const playerId of [1, 2, 3]) {
      await ShipDesignsRepo.copyDefaultsForPlayer(playerId);
      await PlayerResearchAllocationRepo.ensureExists(playerId);
    }

    const [star] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Contested',
        x: 0.5,
        y: 0.5,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    starId = star.id;

    const [planet] = await PlanetsRepo.insertMany([
      {
        star_id: starId,
        name: 'Fortress',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: 2,
        population: 2,
        industry: 50,
        troops: 50,
      },
    ]);
    defenderPlanetId = planet.id;
    await PlanetsRepo.updateColumn(defenderPlanetId, 'defense', 50);
    await PlanetsRepo.updateColumn(defenderPlanetId, 'defenseResources', 0);
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  async function insertUnarmedShip(ownerId: number, name: string): Promise<number> {
    const design = await ShipDesignsRepo.create(name, 'tiny', ['colony_base'], ownerId);
    const ship = await ShipsRepo.insert({
      name,
      owner_id: ownerId,
      design_id: design.id,
      location_type: 'star',
      location_id: starId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 50,
      max_hp: 50,
      is_retreating: false,
      is_blockading: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });
    return ship.id;
  }

  it('PD does not initiate combat against an unarmed ship by default', async () => {
    const shipId = await insertUnarmedShip(1, 'P1 Colony');

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 2 },
    });
    expect(res.statusCode).toBe(200);

    const battles = await BattleResultsRepo.getAll();
    expect(battles).toHaveLength(0);
    const ship = await ShipsRepo.getById(shipId);
    expect(ship?.owner_id).toBe(1);
  });

  it('Attack button target selection stores and then clears PD attack order', async () => {
    await insertUnarmedShip(1, 'P1 Colony');
    await insertUnarmedShip(3, 'P3 Colony');

    const res = await app.inject({
      method: 'POST',
      url: '/api/set_attack_targets',
      payload: { currentPlayer: 2, star_id: starId, opponent_ids: [1] },
    });
    expect(res.statusCode).toBe(200);

    const starAfterOrder = (await StarsRepo.getAll()).find((s) => s.id === starId);
    expect(parsePdAttackOrders(starAfterOrder?.pd_attack_targets).get(2)).toEqual([1]);

    const turnRes = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 2 },
    });
    expect(turnRes.statusCode).toBe(200);

    const starAfterTurn = (await StarsRepo.getAll()).find((s) => s.id === starId);
    expect(starAfterTurn?.pd_attack_targets).toBe('');
  });

  it('PD with an attack order engages only selected opponents', async () => {
    const p1ShipId = await insertUnarmedShip(1, 'P1 Colony');
    const p3ShipId = await insertUnarmedShip(3, 'P3 Colony');

    const setRes = await app.inject({
      method: 'POST',
      url: '/api/set_attack_targets',
      payload: { currentPlayer: 2, star_id: starId, opponent_ids: [1] },
    });
    expect(setRes.statusCode).toBe(200);

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 2 },
    });
    expect(res.statusCode).toBe(200);

    const p1Ship = await ShipsRepo.getById(p1ShipId);
    const p3Ship = await ShipsRepo.getById(p3ShipId);
    expect(p1Ship?.owner_id).not.toBe(1); // captured or destroyed — not still owned by P1
    expect(p3Ship?.owner_id).toBe(3);
    expect(p3Ship?.hp).toBe(50);
  });

  it('explicit star defend-only overrides a PD attack order', async () => {
    const shipId = await insertUnarmedShip(1, 'P1 Colony');
    await StarsRepo.updateColumn(starId, 'defend_only_owners', '2');
    await StarsRepo.updateColumn(starId, 'pd_attack_targets', JSON.stringify({ 2: [1] }));

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 2 },
    });
    expect(res.statusCode).toBe(200);

    const battles = await BattleResultsRepo.getAll();
    expect(battles).toHaveLength(0);
    const ship = await ShipsRepo.getById(shipId);
    expect(ship?.owner_id).toBe(1);
  });
});
