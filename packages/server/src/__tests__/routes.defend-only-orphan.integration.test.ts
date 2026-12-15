/**
 * Integration tests for defend-only behavior with orphan cleanup.
 *
 * Verifies that ships on defend-only do not count as "armed presence"
 * in the orphan cleanup, preventing them from forcing surrender of
 * unarmed opponent ships at planet orbit.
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
  PlanetsRepo,
  ShipsRepo,
  ShipDesignsRepo,
} from './integrationFixtures.js';

describe('defend-only ships do not trigger orphan cleanup', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let starId: number;
  let enemyPlanetId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    const { PlayersRepo } = await import('./integrationFixtures.js');
    await PlayersRepo.createPlayers(2);
    await ShipDesignsRepo.copyDefaultsForPlayer(1);
    await ShipDesignsRepo.copyDefaultsForPlayer(2);

    const [star] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Sol',
        x: 0.1,
        y: 0.1,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    starId = star.id;

    // P1 planet at this star
    await PlanetsRepo.insertMany([
      {
        star_id: starId,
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

    // P2 planet at same star
    const [enemyPlanet] = await PlanetsRepo.insertMany([
      {
        star_id: starId,
        name: 'Alien World',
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
    enemyPlanetId = enemyPlanet.id;
  });

  afterEach(async () => {
    if (app) await app.close();
    await currentPool.close();
  });

  it('defend-only warship does not force surrender of orphan colony ship', async () => {
    const p1WarshipDesign = await ShipDesignsRepo.create('Warship', 'tiny', ['weapon_laser'], 1);
    await ShipsRepo.insert({
      name: 'P1 Destroyer',
      owner_id: 1,
      design_id: p1WarshipDesign.id,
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

    const p2ColonyDesign = await ShipDesignsRepo.create('P2 Colony', 'tiny', ['colony_base'], 2);
    await ShipsRepo.insert({
      name: 'P2 Colony Ship',
      owner_id: 2,
      design_id: p2ColonyDesign.id,
      location_type: 'planet',
      location_id: enemyPlanetId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 50,
      max_hp: 50,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    // Set defend-only for P1
    await StarsRepo.updateColumn(starId, 'defend_only_owners', '1');

    // Verify defend_only_owners was set correctly
    const starsAfterSet = await StarsRepo.getAll();
    const starAfterSet = starsAfterSet.find((s) => s.id === starId);
    expect(starAfterSet?.defend_only_owners).toBe('1');

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);

    // P2 colony ship should still exist and belong to P2
    const p2Ships = await ShipsRepo.getByOwner(2);
    const colonySurvives = p2Ships.some((s) => s.name === 'P2 Colony Ship' && s.owner_id === 2);
    expect(colonySurvives).toBe(true);

    // No surrender battle for P2 colony ship
    const body = res.json();
    const battles = (body as any).battles ?? [];
    const surrenderBattle = battles.find(
      (b: any) =>
        b.surrenderedShips?.some(
          (ss: any) => ss.shipName === 'P2 Colony Ship' && ss.newOwnerId === 1
        ) ?? false
    );
    expect(surrenderBattle).toBeUndefined();
  });

  it('without defend-only, armed warship forces surrender of orphan colony ship', async () => {
    const p1WarshipDesign = await ShipDesignsRepo.create('Warship', 'tiny', ['weapon_laser'], 1);
    await ShipsRepo.insert({
      name: 'P1 Destroyer',
      owner_id: 1,
      design_id: p1WarshipDesign.id,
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

    const p2ColonyDesign = await ShipDesignsRepo.create('P2 Colony', 'tiny', ['colony_base'], 2);
    await ShipsRepo.insert({
      name: 'P2 Colony Ship',
      owner_id: 2,
      design_id: p2ColonyDesign.id,
      location_type: 'planet',
      location_id: enemyPlanetId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 50,
      max_hp: 50,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    // defend_only_owners stays empty

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);

    const body = res.json();
    const battles = (body as any).battles ?? [];

    // Colony ship should be affected: either surrendered or destroyed
    const p2ShipsAfter = await ShipsRepo.getByOwner(2);
    const colonyStillP2 = p2ShipsAfter.some((s) => s.name === 'P2 Colony Ship' && s.owner_id === 2);
    const surrendered = battles.some(
      (b: any) =>
        b.surrenderedShips?.some(
          (ss: any) => ss.shipName === 'P2 Colony Ship' && ss.newOwnerId === 1
        ) ?? false
    );
    const destroyed = battles.some(
      (b: any) =>
        b.destroyedUnarmedShips?.some((ds: any) => ds.shipName === 'P2 Colony Ship') ?? false
    );

    expect(surrendered || destroyed || !colonyStillP2).toBe(true);
  });
});
