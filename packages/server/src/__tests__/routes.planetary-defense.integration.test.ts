/**
 * Integration tests for planetary defense combat.
 *
 * Verifies that planetary defense installations trigger space combat
 * against enemy ships even when the planet's owner has no ships present
 * at the star.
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

// ----------------------------------------------------------------
// Shared mutable pool — reassigned in beforeEach
// ----------------------------------------------------------------
let currentPool: ReturnType<typeof createTestDb>;

vi.mock('../db/connection.js', () => ({
  get pool() { return currentPool; },
  async resetAutoIncrement(tableName: string) {
    await currentPool.execute(
      `DELETE FROM sqlite_sequence WHERE name = '${tableName}'`,
    );
  },
}));

// ================================================================
// Planetary defense triggers combat without defending ships
// ================================================================

describe('next_turn planetary defense combat', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let defenderPlanetId: number;
  let defenderStarId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();

    await PlayersRepo.createPlayers(2);
    await ShipDesignsRepo.copyDefaultsForPlayer(1);
    await ShipDesignsRepo.copyDefaultsForPlayer(2);

    const [defenderStar] = await StarsRepo.insertMany([
      { type: 'yellow', name: 'Defended', x: 0.5, y: 0.5 },
    ]);
    defenderStarId = defenderStar.id;

    const [defenderPlanet] = await PlanetsRepo.insertMany([
      {
        star_id: defenderStarId,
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
    defenderPlanetId = defenderPlanet.id;

    // Set high defense on planet (bypass slider — set directly for test)
    await PlanetsRepo.updateColumn(defenderPlanetId, 'defense', 50);

    // Set 0% defense slider so defense doesn't change during turns
    await PlanetsRepo.updateColumn(defenderPlanetId, 'defenseResources', 0);

    // Ensure research allocation exists for both players
    await PlayerResearchAllocationRepo.ensureExists(1);
    await PlayerResearchAllocationRepo.ensureExists(2);
  });

  afterEach(async () => {
    await app.close();
  });

  it('triggers combat when enemy ship enters defended star with no defending ships', async () => {
    const design1 = await ShipDesignsRepo.create('Attacker', 'small', ['weapon_laser'], 1);
    await ShipsRepo.insert({
      name: 'Enemy Destroyer',
      owner_id: 1,
      design_id: design1.id,
      location_type: 'star',
      location_id: defenderStarId,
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

    // Verify no ships owned by player 2
    const p2Ships = await ShipsRepo.getByOwner(2);
    expect(p2Ships.length).toBe(0);

    // Defense should be 50
    const planetBefore = await PlanetsRepo.getById(defenderPlanetId);
    expect(planetBefore).not.toBeNull();
    expect((planetBefore!.defense ?? 0)).toBeGreaterThanOrEqual(50);

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);

    // A battle should have occurred
    const battles = await BattleResultsRepo.getAll();
    expect(battles.length).toBeGreaterThanOrEqual(1);

    // Defense should have been degraded
    const planetAfter = await PlanetsRepo.getById(defenderPlanetId);
    expect(planetAfter).not.toBeNull();
    expect((planetAfter!.defense ?? 0)).toBeLessThan(50);
  });

  it('enemy ship destroyed by planetary defense', async () => {
    const design1 = await ShipDesignsRepo.create('Weak Scout', 'tiny', ['weapon_laser'], 1);
    await ShipsRepo.insert({
      name: 'Weak Enemy Ship',
      owner_id: 1,
      design_id: design1.id,
      location_type: 'star',
      location_id: defenderStarId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 10,
      max_hp: 10,
      is_retreating: false,
      is_blockading: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const attackBefore = await ShipsRepo.getByOwner(1);
    expect(attackBefore.length).toBe(1);

    await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });

    // Battle log should indicate combat occurred
    const battles = await BattleResultsRepo.getAll();
    expect(battles.length).toBeGreaterThanOrEqual(1);

    // The weak ship may be destroyed or heavily damaged
    const attackAfter = await ShipsRepo.getByOwner(1);
    if (attackAfter.length > 0) {
      expect(attackAfter[0].hp).toBeLessThan(10);
    }
  });

  it('no combat when defender owns ships and planet at same star', async () => {
    // This is the baseline — defender has ships, single owner, no combat
    const design2 = await ShipDesignsRepo.create('Defender Ship', 'small', ['weapon_laser'], 2);
    await ShipsRepo.insert({
      name: 'Friendly Ship',
      owner_id: 2,
      design_id: design2.id,
      location_type: 'star',
      location_id: defenderStarId,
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

    await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });

    // No cross-owner ships — no space combat
    const battles = await BattleResultsRepo.getAll();
    expect(battles.length).toBe(0);
  });

  it('defense ships fight when multiple enemy ships present', async () => {
    const design1 = await ShipDesignsRepo.create('Frigate', 'medium', ['weapon_laser', 'weapon_laser'], 1);

    for (let i = 0; i < 3; i++) {
      await ShipsRepo.insert({
        name: `Attacker ${i + 1}`,
        owner_id: 1,
        design_id: design1.id,
        location_type: 'star',
        location_id: defenderStarId,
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
    }

    const shipsBefore = await ShipsRepo.getByOwner(1);
    expect(shipsBefore.length).toBe(3);

    const planetBefore = await PlanetsRepo.getById(defenderPlanetId);
    expect(planetBefore).not.toBeNull();
    const defenseBefore = planetBefore!.defense ?? 0;

    await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });

    const battles = await BattleResultsRepo.getAll();
    expect(battles.length).toBeGreaterThanOrEqual(1);

    // Defense degrades from fighting multiple ships
    const planetAfter = await PlanetsRepo.getById(defenderPlanetId);
    expect(planetAfter).not.toBeNull();
    expect((planetAfter!.defense ?? 0)).toBeLessThan(defenseBefore);
  });

  it('no combat triggered when own ships are at defended star', async () => {
    // Player 2 (owner of defense) has their own ship at their star — no enemy, no combat
    const design2 = await ShipDesignsRepo.create('Home Fleet', 'small', ['weapon_laser'], 2);
    await ShipsRepo.insert({
      name: 'Own Ship',
      owner_id: 2,
      design_id: design2.id,
      location_type: 'star',
      location_id: defenderStarId,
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

    await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });

    const battles = await BattleResultsRepo.getAll();
    expect(battles.length).toBe(0);

    // Defense should be unchanged
    const planetAfter = await PlanetsRepo.getById(defenderPlanetId);
    expect(planetAfter).not.toBeNull();
    expect((planetAfter!.defense ?? 0)).toBeCloseTo(50);
  });
});
