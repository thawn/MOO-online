/**
 * Integration tests for intercept route — success paths.
 * Error paths are covered in routes.intercept.integration.test.ts.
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

describe('POST /api/intercept — success paths', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let star1Id: number;
  let star2Id: number;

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
        x: 0.13,
        y: 0.13,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    star1Id = star1.id;
    star2Id = star2.id;
  });

  afterEach(async () => {
    await currentPool.execute('DELETE FROM tech');
    await currentPool.execute('DELETE FROM player_techs');
    await app.close();
    currentPool.close();
  });

  async function seedInterceptTech(playerId: number) {
    const { TechRepo } = await import('../db/repositories/TechRepo.js');
    const allTechs = await TechRepo.getAll();
    const interceptTech = allTechs.find((t) => t.name === 'FTL Interception');
    if (interceptTech) {
      await currentPool.execute(`INSERT INTO player_techs (player_id, tech_id) VALUES (?, ?)`, [
        playerId,
        interceptTech.id,
      ]);
    }
    await currentPool.execute(`UPDATE players SET can_intercept = 1 WHERE id = ?`, [playerId]);
  }

  async function createArmedInterceptor(playerId: number, starId: number) {
    const armedDesign = await ShipDesignsRepo.create(
      'Interceptor',
      'tiny',
      ['ftl_drive', 'weapon_laser'],
      playerId
    );
    return ShipsRepo.insert({
      name: 'Interceptor',
      owner_id: playerId,
      design_id: armedDesign.id,
      location_type: 'star',
      location_id: starId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 100,
      max_hp: 100,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });
  }

  async function createTransitTarget(playerId: number, fromStarId: number, toStarId: number) {
    const p2Designs = await ShipDesignsRepo.getForPlayer(playerId);
    const targetDesign = p2Designs[0];
    return ShipsRepo.insert({
      name: 'Target',
      owner_id: playerId,
      design_id: targetDesign.id,
      location_type: 'transit',
      location_id: fromStarId,
      dest_star_id: toStarId,
      transit_progress: 0.2,
      hp: 50,
      max_hp: 50,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });
  }

  it('returns 200 with battle result when interception is successful', async () => {
    await seedInterceptTech(1);
    const interceptor = await createArmedInterceptor(1, star1Id);
    const target = await createTransitTarget(2, star1Id, star2Id);

    const res = await app.inject({
      method: 'POST',
      url: '/api/intercept',
      payload: {
        currentPlayer: 1,
        ship_id: interceptor.id,
        target_ship_id: target.id,
      },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.message).toBe('Interception resolved');
    expect(body.battle).toBeDefined();
    expect(body.battle.star_id).toBe(star2Id);
    expect(body.battle.interceptingPlayerId).toBe(1);
  });

  it('returns 400 when interceptor lacks FTL drive or weapons', async () => {
    await seedInterceptTech(1);
    const ftlOnlyDesign = await ShipDesignsRepo.create('Scout', 'tiny', ['ftl_drive'], 1);
    const interceptor = await ShipsRepo.insert({
      name: 'Scout',
      owner_id: 1,
      design_id: ftlOnlyDesign.id,
      location_type: 'star',
      location_id: star1Id,
      dest_star_id: null,
      transit_progress: 0,
      hp: 100,
      max_hp: 100,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });
    const target = await createTransitTarget(2, star1Id, star2Id);

    const res = await app.inject({
      method: 'POST',
      url: '/api/intercept',
      payload: {
        currentPlayer: 1,
        ship_id: interceptor.id,
        target_ship_id: target.id,
      },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/FTL drive and weapons/i);
  });

  it('returns 400 when target is out of interception range', async () => {
    const farStar = await StarsRepo.insertMany([
      {
        type: 'red',
        name: 'Far',
        x: 0.9,
        y: 0.9,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    await seedInterceptTech(1);

    const interceptor = await createArmedInterceptor(1, star1Id);
    const target = await createTransitTarget(2, farStar[0].id, star2Id);

    const res = await app.inject({
      method: 'POST',
      url: '/api/intercept',
      payload: {
        currentPlayer: 1,
        ship_id: interceptor.id,
        target_ship_id: target.id,
      },
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/interception range/i);
  });
});
