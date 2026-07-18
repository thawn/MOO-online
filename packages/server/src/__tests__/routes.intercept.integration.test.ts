/**
 * Integration tests for intercept route.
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
  PlayersRepo,
} from './integrationFixtures.js';

describe('POST /api/intercept', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let starId: number;
  let destStarId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await PlayersRepo.createPlayers(2);
    await ShipDesignsRepo.copyDefaultsForPlayer(1);
    await ShipDesignsRepo.copyDefaultsForPlayer(2);
    const [star1, star2] = await StarsRepo.insertMany([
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
        name: 'Alpha',
        x: 0.15,
        y: 0.15,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    starId = star1.id;
    destStarId = star2.id;
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('returns 400 without currentPlayer', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/intercept',
      payload: { ship_id: 1, target_ship_id: 2 },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 without ship_id or target_ship_id', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/intercept',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 for non-existent interceptor', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/intercept',
      payload: { currentPlayer: 1, ship_id: 999, target_ship_id: 2 },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/interceptor ship not found/i);
  });

  it('returns 400 for non-existent target', async () => {
    const p1Designs = await ShipDesignsRepo.getForPlayer(1);
    await ShipsRepo.insert({
      name: 'Interceptor',
      owner_id: 1,
      design_id: p1Designs[0].id,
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

    const res = await app.inject({
      method: 'POST',
      url: '/api/intercept',
      payload: { currentPlayer: 1, ship_id: 1, target_ship_id: 999 },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/target ship not found/i);
  });

  it('returns 403 when interceptor not owned by player', async () => {
    const p1Designs = await ShipDesignsRepo.getForPlayer(1);
    const p2Designs = await ShipDesignsRepo.getForPlayer(2);

    await ShipsRepo.insert({
      name: 'Interceptor',
      owner_id: 1,
      design_id: p1Designs[0].id,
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
    await ShipsRepo.insert({
      name: 'Target',
      owner_id: 2,
      design_id: p2Designs[0].id,
      location_type: 'transit',
      location_id: starId,
      dest_star_id: destStarId,
      transit_progress: 0.5,
      hp: 20,
      max_hp: 20,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/intercept',
      payload: { currentPlayer: 2, ship_id: 1, target_ship_id: 2 },
    });
    expect(res.statusCode).toBe(403);
  });

  it('returns 400 when intercepting own ships', async () => {
    const p1Designs = await ShipDesignsRepo.getForPlayer(1);
    await ShipsRepo.insert({
      name: 'Interceptor',
      owner_id: 1,
      design_id: p1Designs[0].id,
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
    await ShipsRepo.insert({
      name: 'Target',
      owner_id: 1,
      design_id: p1Designs[0].id,
      location_type: 'transit',
      location_id: starId,
      dest_star_id: destStarId,
      transit_progress: 0.5,
      hp: 20,
      max_hp: 20,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/intercept',
      payload: { currentPlayer: 1, ship_id: 1, target_ship_id: 2 },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/own ships/i);
  });

  it('returns 400 when target is not in transit', async () => {
    const p1Designs = await ShipDesignsRepo.getForPlayer(1);
    const p2Designs = await ShipDesignsRepo.getForPlayer(2);

    await ShipsRepo.insert({
      name: 'Interceptor',
      owner_id: 1,
      design_id: p1Designs[0].id,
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
    await ShipsRepo.insert({
      name: 'Target',
      owner_id: 2,
      design_id: p2Designs[0].id,
      location_type: 'star',
      location_id: destStarId,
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
      url: '/api/intercept',
      payload: { currentPlayer: 1, ship_id: 1, target_ship_id: 2 },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/FTL transit/i);
  });

  it('returns 403 when FTL Interception tech not researched', async () => {
    const p1Designs = await ShipDesignsRepo.getForPlayer(1);

    await ShipsRepo.insert({
      name: 'Interceptor',
      owner_id: 1,
      design_id: p1Designs[0].id,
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

    await ShipsRepo.insert({
      name: 'Target',
      owner_id: 2,
      design_id: p1Designs[0].id,
      location_type: 'transit',
      location_id: starId,
      dest_star_id: destStarId,
      transit_progress: 0.5,
      hp: 20,
      max_hp: 20,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/intercept',
      payload: { currentPlayer: 1, ship_id: 1, target_ship_id: 2 },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().message).toMatch(/FTL Interception/i);
  });
});
