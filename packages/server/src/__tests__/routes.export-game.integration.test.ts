/**
 * Integration tests for export/import game route.
 *
 * Tests /api/export_game and /api/import_game endpoints.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { RowDataPacket } from 'mysql2/promise';
import { createTestDb } from './testDb.js';
import { buildApp, seedMinimalGame } from './integrationFixtures.js';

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

describe('GET /api/export_game', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();
  });

  afterEach(async () => {
    await app.close();
    await currentPool.close();
  });

  it('returns a valid snapshot with exportable data', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/export_game',
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();

    expect(body.version).toBe(8);
    expect(body.turn).toBeTypeOf('number');
    for (const key of [
      'players',
      'stars',
      'planets',
      'ship_designs',
      'fleets',
      'ships',
      'explored_stars',
      'ship_build_queue',
      'player_techs',
      'player_research_allocation',
      'player_treaties',
      'player_diplomatic_states',
      'player_tributes',
      'pending_treaty_offers',
      'player_treaty_tracking',
      'ai_diplomatic_intents',
      'ai_attack_campaigns',
      'battle_results',
    ]) {
      expect(Array.isArray(body[key]), key).toBe(true);
    }
  });

  it('includes stars from the seeded game', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/export_game',
    });

    const body = res.json();
    expect(body.stars.length).toBeGreaterThanOrEqual(1);

    const star = body.stars[0];
    expect(star).toHaveProperty('id');
    expect(star).toHaveProperty('name');
    expect(star).toHaveProperty('type');
    expect(star).toHaveProperty('x');
    expect(star).toHaveProperty('y');
  });

  it('includes planets from the seeded game', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/export_game',
    });

    const body = res.json();
    expect(body.planets.length).toBeGreaterThanOrEqual(1);

    const planet = body.planets[0];
    expect(planet).toHaveProperty('id');
    expect(planet).toHaveProperty('star_id');
    expect(planet).toHaveProperty('name');
    expect(planet).toHaveProperty('environment');
    expect(planet).toHaveProperty('size');
  });

  it('maps owner_id correctly for planets and ships', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/export_game',
    });

    const body = res.json();
    for (const ship of body.ships) {
      expect(ship.owner_id).toBeTypeOf('number');
    }
    for (const player of body.players) {
      expect(player).toHaveProperty('id');
      expect(player).toHaveProperty('name');
    }
  });
});

describe('POST /api/import_game', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();
  });

  afterEach(async () => {
    await app.close();
    await currentPool.close();
  });

  it('rejects invalid snapshot (no version)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/import_game',
      payload: {},
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain('Invalid replay snapshot');
  });

  it('rejects null body', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/import_game',
    });
    expect(res.statusCode).toBe(400);
  });

  it('rejects snapshots with a different version', async () => {
    const snapshot = (await app.inject({ method: 'GET', url: '/api/export_game' })).json();
    snapshot.version = 1;

    const res = await app.inject({
      method: 'POST',
      url: '/api/import_game',
      payload: snapshot,
    });
    expect(res.statusCode).toBe(400);
  });

  it('round-trips every runtime table and field', async () => {
    const [designRows] = await currentPool.execute<RowDataPacket[]>(
      'SELECT id FROM ship_designs WHERE owner_id = 1 LIMIT 1'
    );
    const designId = Number(designRows[0].id);
    await currentPool.execute(
      `UPDATE players SET research_chance=0.33, troop_factor=0.7, troop_attack=2.2,
         troop_regeneration=0.4, status='active', aggression_factor=1.7,
         war_threshold_pp=1500, credits_per_gdp=0.25, credits=432.5 WHERE id=1`
    );
    await currentPool.execute(
      "UPDATE stars SET system_focus='research', deployment_target_star_id=2, defend_only_owners='1,2' WHERE id=1"
    );
    await currentPool.execute('UPDATE planets SET troops=7 WHERE id=1');
    await currentPool.execute("INSERT INTO fleets (id, owner_id, name) VALUES (5, 1, 'Fleet')");
    await currentPool.execute(
      `INSERT INTO ships (id, owner_id, design_id, name, location_type, location_id,
         dest_star_id, transit_progress, origin_x, origin_y, hp, max_hp, is_retreating,
         dispatched_this_turn, fleet_id, is_blockading)
       VALUES (10, 1, ?, 'Ship', 'star', 1, NULL, 0, 0.1, 0.2, 10, 10, 0, 1, 5, 1)`,
      [designId]
    );
    await currentPool.execute(
      `INSERT INTO ship_build_queue (id, planet_id, design_id, production_points_invested,
         position, is_trade_goods, is_repeat, credits_allocated)
       VALUES (4, 1, ?, 5.5, 0, 0, 1, 12.5)`,
      [designId]
    );
    await currentPool.execute(
      'INSERT INTO explored_stars (id, player_id, star_id) VALUES (9, 1, 2)'
    );
    await currentPool.execute(
      `INSERT INTO player_treaties (player1_id, player2_id, treaty_type, trade_active,
         last_proposal_turn, last_standing_improved_turn, created_turn)
       VALUES (1, 2, 'non_aggression', 1, 2, 3, 1)`
    );
    await currentPool.execute(
      `INSERT INTO player_diplomatic_states (player_id, opponent_id, standing_score,
         previous_standing_score, techs_shared)
       VALUES (1, 2, 12.5, 10.0, '[1,2]')`
    );
    await currentPool.execute(
      `INSERT INTO player_tributes (payer_id, recipient_id, amount_per_turn, duration,
         turns_remaining, remaining_payments, total_standing_delta, standing_turn_share,
         standing_applied_so_far, created_turn)
       VALUES (1, 2, 10, 3, 2, 7, 5.0, 1.5, 2.0, 1)`
    );
    await currentPool.execute(
      `INSERT INTO battle_results (id, turn_number, owner_id, json_blob)
       VALUES (8, 1, 1, '{"test":true}')`
    );

    const before = (await app.inject({ method: 'GET', url: '/api/export_game' })).json();
    const importRes = await app.inject({
      method: 'POST',
      url: '/api/import_game',
      payload: before,
    });
    expect(importRes.statusCode).toBe(200);
    expect(importRes.json()).toEqual({ ok: true });

    const after = (await app.inject({ method: 'GET', url: '/api/export_game' })).json();
    expect(after).toEqual(before);
  });

  it('rolls back the whole import when a constraint fails', async () => {
    const before = (await app.inject({ method: 'GET', url: '/api/export_game' })).json();

    const broken = structuredClone(before);
    broken.players[0].name = 'Changed';
    broken.player_research_allocation = [
      {
        player_id: 1,
        industry_pct: 20,
        research_pct: 20,
        defense_pct: 20,
        planetology_pct: 20,
        propulsion_pct: 20,
        current_industry_tech_level: 0,
        current_research_tech_level: 0,
        current_defense_tech_level: 0,
        current_planetology_tech_level: 0,
        current_propulsion_tech_level: 0,
        industry_progress: 0,
        research_progress: 0,
        defense_progress: 0,
        planetology_progress: 0,
        propulsion_progress: 0,
        research_focus: 'industry',
        locked_categories: '',
      },
      {
        player_id: 1,
        industry_pct: 20,
        research_pct: 20,
        defense_pct: 20,
        planetology_pct: 20,
        propulsion_pct: 20,
        current_industry_tech_level: 0,
        current_research_tech_level: 0,
        current_defense_tech_level: 0,
        current_planetology_tech_level: 0,
        current_propulsion_tech_level: 0,
        industry_progress: 0,
        research_progress: 0,
        defense_progress: 0,
        planetology_progress: 0,
        propulsion_progress: 0,
        research_focus: 'industry',
        locked_categories: '',
      },
    ];

    const importRes = await app.inject({
      method: 'POST',
      url: '/api/import_game',
      payload: broken,
    });
    expect(importRes.statusCode).toBeGreaterThanOrEqual(400);

    const after = (await app.inject({ method: 'GET', url: '/api/export_game' })).json();
    expect(after).toEqual(before);
  });
});
