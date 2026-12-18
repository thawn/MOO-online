/**
 * Integration tests for ship-to-planet encounter diplomatic contact.
 *
 * When a player's ship arrives at a star system containing an opponent's
 * planet (no enemy ships present), diplomatic contact should be established.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import {
  buildApp,
  seedMinimalGame,
  PlanetsRepo,
  ShipsRepo,
  ShipDesignsRepo,
  StarsRepo,
} from './integrationFixtures.js';

// Unused imports kept for clarity
void PlanetsRepo;
void StarsRepo;
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';

// ----------------------------------------------------------------
// Shared mutable pool — reassigned in beforeEach
// ----------------------------------------------------------------
let currentPool: ReturnType<typeof createTestDb>;

vi.mock('../db/connection.js', () => ({
  get pool() {
    return currentPool;
  },
  async resetAutoIncrement(tableName: string) {
    void tableName;
    await currentPool.execute(`DELETE FROM sqlite_sequence WHERE name = '${tableName}'`);
  },
}));

vi.mock('../galaxy/generator.js', () => ({
  generateGalaxy: vi.fn(),
}));

function findDiplo(body: any, opponentId: number) {
  return (body.diplomaticStates || []).find((d: any) => d.opponentId === opponentId);
}

// ================================================================
// Ship-to-planet encounter contact
// ================================================================

describe('Ship-to-planet encounter diplomatic contact', () => {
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

  it('establishes contact when P1 ship arrives at P2 planet star', async () => {
    // Create P2 planet at star1 (same system as P1's planet)
    const p2Designs = await ShipDesignsRepo.getForPlayer(2);
    const p2Scout = p2Designs.find((d) => d.name === 'Scout')!;

    // P1 ship at P2's star (star2), where P2 has a planet but no ships
    await ShipsRepo.insert({
      name: 'P1Scout',
      owner_id: 1,
      design_id: p2Scout.id,
      location_type: 'star',
      location_id: 2,
      dest_star_id: null,
      transit_progress: 0,
      hp: 30,
      max_hp: 30,
      is_retreating: false,
      is_blockading: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    // P2 has no ships at star2, so no combat will trigger
    // Before next_turn: no diplomatic states exist (stars far apart, no detection)
    let res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    let body = JSON.parse(res.body);
    expect(findDiplo(body, 2)).toBeUndefined();

    // After next_turn: ship at P2 planet's star should establish contact
    res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    body = JSON.parse(res.body);
    expect(findDiplo(body, 2)).toBeDefined();
    expect(findDiplo(body, 2)?.standing).toBe(0);
  });

  it('establishes contact when P1 ship is at P2 planet directly', async () => {
    const p1Designs = await ShipDesignsRepo.getForPlayer(1);
    const p1Scout = p1Designs.find((d) => d.name === 'Scout')!;

    // P1 ship orbiting P2's planet (New Eden is at star2)
    await ShipsRepo.insert({
      name: 'P1Recon',
      owner_id: 1,
      design_id: p1Scout.id,
      location_type: 'planet',
      location_id: 2,
      dest_star_id: null,
      transit_progress: 0,
      hp: 30,
      max_hp: 30,
      is_retreating: false,
      is_blockading: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(findDiplo(body, 2)).toBeDefined();
    expect(findDiplo(body, 2)?.standing).toBe(0);
  });

  it('does not establish contact for transit ships passing through', async () => {
    const p1Designs = await ShipDesignsRepo.getForPlayer(1);
    const p1Scout = p1Designs.find((d) => d.name === 'Scout')!;

    // P1 ship in transit to P2's star
    await ShipsRepo.insert({
      name: 'P1FtlShip',
      owner_id: 1,
      design_id: p1Scout.id,
      location_type: 'transit',
      location_id: 1,
      dest_star_id: 2,
      transit_progress: 0.5,
      hp: 30,
      max_hp: 30,
      is_retreating: false,
      is_blockading: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    // Transit ships should NOT establish contact
    expect(findDiplo(body, 2)).toBeUndefined();
  });

  it('contact persists after ship leaves the system', async () => {
    const p1Designs = await ShipDesignsRepo.getForPlayer(1);
    const p1Scout = p1Designs.find((d) => d.name === 'Scout')!;

    // P1 ship at P2's star
    await ShipsRepo.insert({
      name: 'P1Scout',
      owner_id: 1,
      design_id: p1Scout.id,
      location_type: 'star',
      location_id: 2,
      dest_star_id: null,
      transit_progress: 0,
      hp: 30,
      max_hp: 30,
      is_retreating: false,
      is_blockading: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    // Turn 1: contact established
    let res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    expect(findDiplo(JSON.parse(res.body), 2)).toBeDefined();

    // Move ship back home by directly updating the DB
    const p1Ships = await ShipsRepo.getByOwner(1);
    const scoutShip = p1Ships.find((s) => s.name === 'P1Scout')!;
    await ShipsRepo.update({
      ...scoutShip,
      location_type: 'star',
      location_id: 1,
      dest_star_id: null,
      transit_progress: 0,
    });

    // Turn 2: ship gone from P2's system, but contact persists
    res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    expect(findDiplo(JSON.parse(res.body), 2)).toBeDefined();
  });

  it('establishes bidirectional contact via DB row creation', async () => {
    const p1Designs = await ShipDesignsRepo.getForPlayer(1);
    const p1Scout = p1Designs.find((d) => d.name === 'Scout')!;

    await ShipsRepo.insert({
      name: 'P1Scout',
      owner_id: 1,
      design_id: p1Scout.id,
      location_type: 'star',
      location_id: 2,
      dest_star_id: null,
      transit_progress: 0,
      hp: 30,
      max_hp: 30,
      is_retreating: false,
      is_blockading: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    // Before: no rows
    let row = await DiplomaticStatesRepo.getStanding(1, 2);
    expect(row).toBe(0); // ensureExists returns 0 default, need to check via DB
    // Actually getStanding returns 0 when no row exists. Check via raw query.
    let result = await currentPool.execute('SELECT COUNT(*) as cnt FROM player_diplomatic_states');
    const cntBefore = (result[0] as any[])[0].cnt;
    expect(cntBefore).toBe(0);

    await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });

    // After next_turn: ensureExists should create row for (1, 2)
    result = await currentPool.execute(
      'SELECT player_id, opponent_id FROM player_diplomatic_states'
    );
    const rows = result[0] as any[];
    expect(rows.some((r: any) => r.player_id === 1 && r.opponent_id === 2)).toBe(true);
  });
});
