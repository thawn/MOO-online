import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import { buildApp } from './integrationFixtures.js';
import {
  PlanetsRepo,
  PlayersRepo,
  ShipsRepo,
  ShipDesignsRepo,
  ShipBuildQueueRepo,
  StarsRepo,
} from './integrationFixtures.js';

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

// ================================================================
// Ship visibility — spotted and detected via get_player_game_data
// ================================================================

describe('ship visibility — spotted and detected via get_player_game_data', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    // Stars at known distances from P1's homeworld (star1 at 0.5, 0.5)
    const [star1] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Home',
        x: 0.5,
        y: 0.5,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    const [_star2] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Spotted',
        x: 0.58,
        y: 0.5,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    const [_star3] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Detected',
        x: 0.52,
        y: 0.5,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    // star2 is 0.08 from start1 → spotted (>0.05, <0.10)
    // star3 is 0.02 from start1 → detected (<0.05)
    await PlayersRepo.createPlayers(2);
    await ShipDesignsRepo.copyDefaultsForPlayer(1);
    await ShipDesignsRepo.copyDefaultsForPlayer(2);
    await PlanetsRepo.insertMany([
      {
        star_id: star1.id,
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
    ]);
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('enemy ship at spotted range (0.08) appears in ships.spotted', async () => {
    const designs = await ShipDesignsRepo.getForPlayer(2);
    await ShipsRepo.insert({
      name: 'SpottedEnemy',
      owner_id: 2,
      design_id: designs[0].id,
      location_type: 'star',
      location_id: 2,
      dest_star_id: null,
      transit_progress: 0,
      hp: 20,
      max_hp: 20,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.ships.spotted).toHaveLength(1);
    expect(body.ships.spotted[0].name).toBe('SpottedEnemy');
    expect(body.ships.spotted[0].transit_dest_x).toBeNull();
    expect(body.ships.spotted[0].transit_dest_y).toBeNull();
    expect(body.ships.spotted[0].transit_progress).toBe(0);
    expect(body.ships.detected).toHaveLength(0);
  });

  it('enemy ship at detected range (0.02) appears in ships.detected with full shape', async () => {
    const designs = await ShipDesignsRepo.getForPlayer(2);
    await ShipsRepo.insert({
      name: 'DetectedEnemy',
      owner_id: 2,
      design_id: designs[0].id,
      location_type: 'star',
      location_id: 3,
      dest_star_id: null,
      transit_progress: 0,
      hp: 30,
      max_hp: 30,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.ships.detected).toHaveLength(1);
    const detected = body.ships.detected[0];
    expect(detected.name).toBe('DetectedEnemy');
    expect(detected.hp).toBeGreaterThan(0);
    expect(detected.max_hp).toBeGreaterThan(0);
    expect(detected.owner_id).toBe(2);
    expect(body.ships.spotted).toHaveLength(0);
  });

  it('spotted transit ship has dest coords, not star id', async () => {
    const designs = await ShipDesignsRepo.getForPlayer(2);
    // ship transiting from star2(0.58,0.5) to star3(0.52,0.5) at 30% progress
    // position = (0.58 - 0.06*0.3, 0.5) = (0.562, 0.5), distance from P1(0.5,0.5) = 0.062 → spotted
    await ShipsRepo.insert({
      name: 'TransitEnemy',
      owner_id: 2,
      design_id: designs[0].id,
      location_type: 'transit',
      location_id: 2,
      dest_star_id: 3,
      transit_progress: 0.3,
      hp: 20,
      max_hp: 20,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.ships.spotted).toHaveLength(1);
    const spotted = body.ships.spotted[0];
    expect(spotted.name).toBe('TransitEnemy');
    expect(spotted.transit_dest_x).toBe(0.52); // star3 x
    expect(spotted.transit_dest_y).toBe(0.5); // star3 y
    expect(spotted.transit_progress).toBeCloseTo(0.3, 5);
  });

  it('P2 does not see P2 ships in own array', async () => {
    const designs = await ShipDesignsRepo.getForPlayer(2);
    await ShipsRepo.insert({
      name: 'P2Ship',
      owner_id: 2,
      design_id: designs[0].id,
      location_type: 'star',
      location_id: 2,
      dest_star_id: null,
      transit_progress: 0,
      hp: 20,
      max_hp: 20,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 2 },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.ships.own).toHaveLength(1);
    expect(body.ships.own[0].name).toBe('P2Ship');
  });
});
