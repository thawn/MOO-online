/**
 * Integration tests for loading troops onto interstellar troop ships via
 * POST /api/transfer_troops, and for interstellar troop ships surviving
 * invasion as empty hulls.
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
  seedMinimalGame,
  StarsRepo,
  ShipsRepo,
  ShipDesignsRepo,
  PlanetsRepo,
  PlayersRepo,
  advanceTurnThroughOffers,
} from './integrationFixtures.js';

// ================================================================
// POST /api/transfer_troops
// ================================================================

describe('POST /api/transfer_troops', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let starId: number;
  let secondStarId: number;
  let planetId: number;
  let interDesignId: number;
  let regularDesignId: number;
  let doubleRegularDesignId: number;

  type ShipInsert = Parameters<typeof ShipsRepo.insert>[0];

  async function insertShip(
    overrides: Partial<ShipInsert> & { design_id: number }
  ): Promise<number> {
    const ship = await ShipsRepo.insert({
      name: overrides.name ?? 'Ship',
      owner_id: overrides.owner_id ?? 1,
      design_id: overrides.design_id,
      location_type: overrides.location_type ?? 'star',
      location_id: overrides.location_id ?? starId,
      dest_star_id: null,
      transit_progress: 0,
      origin_x: null,
      origin_y: null,
      hp: overrides.hp ?? 20,
      max_hp: overrides.max_hp ?? 20,
      is_retreating: false,
      fleet_id: null,
      troops: overrides.troops,
    });
    return ship.id;
  }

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
        x: 0.9,
        y: 0.9,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    starId = star1.id;
    secondStarId = star2.id;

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
    const [planet] = await PlanetsRepo.getByStarId(starId);
    planetId = planet.id;

    interDesignId = (
      await ShipDesignsRepo.create(
        'Interstellar Troop Transport',
        'small',
        ['ftl_drive', 'troop_pod'],
        1
      )
    ).id;
    regularDesignId = (await ShipDesignsRepo.create('Troop Transport', 'tiny', ['troop_pod'], 1))
      .id;
    doubleRegularDesignId = (
      await ShipDesignsRepo.create('Heavy Troop Transport', 'small', ['troop_pod', 'troop_pod'], 1)
    ).id;
  });

  afterEach(async () => {
    await app.close();
    await currentPool.close();
  });

  it('loads troops onto an empty interstellar troop ship and consumes the regular transport', async () => {
    const targetId = await insertShip({ name: 'Target', design_id: interDesignId, troops: 0 });
    const donorId = await insertShip({ name: 'Donor', design_id: regularDesignId, troops: 1 });

    const res = await app.inject({
      method: 'POST',
      url: '/api/transfer_troops',
      payload: { currentPlayer: 1, target_ship_id: targetId, donor_ship_ids: [donorId] },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.troops_loaded).toBe(1);
    expect(body.consumed_donor_ids).toEqual([donorId]);

    const target = await ShipsRepo.getById(targetId);
    expect(target?.troops).toBe(1);
    expect(await ShipsRepo.getById(donorId)).toBeNull();
  });

  it('allows a donor orbiting a planet at the same star', async () => {
    const targetId = await insertShip({
      name: 'Target',
      design_id: interDesignId,
      location_type: 'star',
      location_id: starId,
      troops: 0,
    });
    const donorId = await insertShip({
      name: 'Donor',
      design_id: regularDesignId,
      location_type: 'planet',
      location_id: planetId,
      troops: 1,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/transfer_troops',
      payload: { currentPlayer: 1, target_ship_id: targetId, donor_ship_ids: [donorId] },
    });
    expect(res.statusCode).toBe(200);
    expect(await ShipsRepo.getById(donorId)).toBeNull();
    expect((await ShipsRepo.getById(targetId))?.troops).toBe(1);
  });

  it('keeps remaining troops on a donor with excess capacity', async () => {
    const targetId = await insertShip({ name: 'Target', design_id: interDesignId, troops: 0 });
    const donorId = await insertShip({
      name: 'HeavyDonor',
      design_id: doubleRegularDesignId,
      troops: 2,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/transfer_troops',
      payload: { currentPlayer: 1, target_ship_id: targetId, donor_ship_ids: [donorId] },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().consumed_donor_ids).toEqual([]);

    expect((await ShipsRepo.getById(targetId))?.troops).toBe(1);
    expect((await ShipsRepo.getById(donorId))?.troops).toBe(1);
  });

  it('rejects an already-full target', async () => {
    const targetId = await insertShip({ name: 'Target', design_id: interDesignId, troops: 1 });
    const donorId = await insertShip({ name: 'Donor', design_id: regularDesignId, troops: 1 });
    const res = await app.inject({
      method: 'POST',
      url: '/api/transfer_troops',
      payload: { currentPlayer: 1, target_ship_id: targetId, donor_ship_ids: [donorId] },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/full/i);
  });

  it('rejects a target that is not an interstellar troop ship', async () => {
    const targetId = await insertShip({ name: 'Target', design_id: regularDesignId, troops: 0 });
    const donorId = await insertShip({ name: 'Donor', design_id: regularDesignId, troops: 1 });
    const res = await app.inject({
      method: 'POST',
      url: '/api/transfer_troops',
      payload: { currentPlayer: 1, target_ship_id: targetId, donor_ship_ids: [donorId] },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/interstellar troop ship/i);
  });

  it('rejects an FTL troop ship as donor', async () => {
    const targetId = await insertShip({ name: 'Target', design_id: interDesignId, troops: 0 });
    const donorId = await insertShip({ name: 'FtlDonor', design_id: interDesignId, troops: 1 });
    const res = await app.inject({
      method: 'POST',
      url: '/api/transfer_troops',
      payload: { currentPlayer: 1, target_ship_id: targetId, donor_ship_ids: [donorId] },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/regular in-system troop transport/i);
  });

  it('rejects a donor at a different star', async () => {
    const targetId = await insertShip({ name: 'Target', design_id: interDesignId, troops: 0 });
    const donorId = await insertShip({
      name: 'Donor',
      design_id: regularDesignId,
      location_id: secondStarId,
      troops: 1,
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/transfer_troops',
      payload: { currentPlayer: 1, target_ship_id: targetId, donor_ship_ids: [donorId] },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/same star system/i);
  });

  it('rejects an empty donor', async () => {
    const targetId = await insertShip({ name: 'Target', design_id: interDesignId, troops: 0 });
    const donorId = await insertShip({ name: 'Donor', design_id: regularDesignId, troops: 0 });
    const res = await app.inject({
      method: 'POST',
      url: '/api/transfer_troops',
      payload: { currentPlayer: 1, target_ship_id: targetId, donor_ship_ids: [donorId] },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/empty/i);
  });

  it('rejects duplicate donors and target as its own donor', async () => {
    const targetId = await insertShip({ name: 'Target', design_id: interDesignId, troops: 0 });
    const donorId = await insertShip({ name: 'Donor', design_id: regularDesignId, troops: 1 });

    const dupRes = await app.inject({
      method: 'POST',
      url: '/api/transfer_troops',
      payload: { currentPlayer: 1, target_ship_id: targetId, donor_ship_ids: [donorId, donorId] },
    });
    expect(dupRes.statusCode).toBe(400);

    const selfRes = await app.inject({
      method: 'POST',
      url: '/api/transfer_troops',
      payload: { currentPlayer: 1, target_ship_id: targetId, donor_ship_ids: [targetId] },
    });
    expect(selfRes.statusCode).toBe(400);
  });

  it('rejects donor ships owned by another player', async () => {
    const targetId = await insertShip({ name: 'Target', design_id: interDesignId, troops: 0 });
    const donorId = await insertShip({
      name: 'EnemyDonor',
      owner_id: 2,
      design_id: regularDesignId,
      troops: 1,
    });
    const res = await app.inject({
      method: 'POST',
      url: '/api/transfer_troops',
      payload: { currentPlayer: 1, target_ship_id: targetId, donor_ship_ids: [donorId] },
    });
    expect(res.statusCode).toBe(403);
  });

  it('loads all star-level targets in one batch, retaining excess donor troops', async () => {
    const first = await insertShip({ design_id: interDesignId, troops: 0 });
    const second = await insertShip({ design_id: interDesignId, troops: 0 });
    const orbitingTarget = await insertShip({
      design_id: interDesignId,
      location_type: 'planet',
      location_id: planetId,
      troops: 0,
    });
    const donor = await insertShip({ design_id: regularDesignId, troops: 1 });
    const orbitingDonor = await insertShip({
      design_id: doubleRegularDesignId,
      location_type: 'planet',
      location_id: planetId,
      troops: 2,
    });
    const enemy = await insertShip({ owner_id: 2, design_id: regularDesignId, troops: 1 });
    const elsewhere = await insertShip({
      design_id: regularDesignId,
      location_id: secondStarId,
      troops: 1,
    });
    const transit = await insertShip({
      design_id: regularDesignId,
      location_type: 'transit',
      troops: 1,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/transfer_all_troops',
      payload: { currentPlayer: 1, star_id: starId },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().troops_loaded).toBe(2);
    expect((await ShipsRepo.getById(first))?.troops).toBe(1);
    expect((await ShipsRepo.getById(second))?.troops).toBe(1);
    expect((await ShipsRepo.getById(orbitingTarget))?.troops).toBe(0);
    expect(await ShipsRepo.getById(donor)).toBeNull();
    expect((await ShipsRepo.getById(orbitingDonor))?.troops).toBe(1);
    expect((await ShipsRepo.getById(enemy))?.troops).toBe(1);
    expect((await ShipsRepo.getById(elsewhere))?.troops).toBe(1);
    expect((await ShipsRepo.getById(transit))?.troops).toBe(1);
  });

  it('stops when donors run out and ignores full and foreign targets', async () => {
    const full = await insertShip({ design_id: interDesignId, troops: 1 });
    const first = await insertShip({ design_id: interDesignId, troops: 0 });
    const second = await insertShip({ design_id: interDesignId, troops: 0 });
    const foreign = await insertShip({ owner_id: 2, design_id: interDesignId, troops: 0 });
    await insertShip({ design_id: regularDesignId, troops: 1 });

    const res = await app.inject({
      method: 'POST',
      url: '/api/transfer_all_troops',
      payload: { currentPlayer: 1, star_id: starId },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().troops_loaded).toBe(1);
    expect((await ShipsRepo.getById(full))?.troops).toBe(1);
    expect((await ShipsRepo.getById(first))?.troops).toBe(1);
    expect((await ShipsRepo.getById(second))?.troops).toBe(0);
    expect((await ShipsRepo.getById(foreign))?.troops).toBe(0);
  });

  it('fills partially loaded targets and does nothing when no donors remain', async () => {
    const design = await ShipDesignsRepo.create(
      'Heavy Interstellar Transport',
      'small',
      ['ftl_drive', 'troop_pod', 'troop_pod'],
      1
    );
    const target = await insertShip({ design_id: design.id, troops: 1 });
    const donor = await insertShip({ design_id: regularDesignId, troops: 1 });
    const payload = { currentPlayer: 1, star_id: starId };
    const first = await app.inject({ method: 'POST', url: '/api/transfer_all_troops', payload });
    expect(first.statusCode).toBe(200);
    expect(first.json().troops_loaded).toBe(1);
    expect((await ShipsRepo.getById(target))?.troops).toBe(2);
    expect(await ShipsRepo.getById(donor)).toBeNull();
    const second = await app.inject({ method: 'POST', url: '/api/transfer_all_troops', payload });
    expect(second.statusCode).toBe(200);
    expect(second.json().troops_loaded).toBe(0);
  });

  it('validates the batch request and leaves unrelated ships untouched', async () => {
    for (const [payload, status] of [
      [{ currentPlayer: 1, star_id: 0 }, 400],
      [{ currentPlayer: 0, star_id: starId }, 400],
      [{ currentPlayer: 1, star_id: 9999 }, 404],
    ] as const) {
      const res = await app.inject({ method: 'POST', url: '/api/transfer_all_troops', payload });
      expect(res.statusCode).toBe(status);
    }
  });

  it('rolls back the batch when a write fails', async () => {
    const target = await insertShip({ design_id: interDesignId, troops: 0 });
    const donor = await insertShip({ design_id: regularDesignId, troops: 1 });
    const update = vi.spyOn(ShipsRepo, 'updateColumn').mockRejectedValueOnce(new Error('DB error'));
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/api/transfer_all_troops',
        payload: { currentPlayer: 1, star_id: starId },
      });
      expect(res.statusCode).toBe(500);
    } finally {
      update.mockRestore();
    }
    expect((await ShipsRepo.getById(target))?.troops).toBe(0);
    expect((await ShipsRepo.getById(donor))?.troops).toBe(1);
  });
});

// ================================================================
// Invasion: interstellar troop ships survive empty
// ================================================================

describe('invasion troop ship survival', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
    await currentPool.close();
  });

  it('keeps FTL troop ships as empty hulls and deletes regular transports on invasion', async () => {
    const earth = (await PlanetsRepo.getByOwner(1))[0];
    await PlanetsRepo.update({
      ...earth,
      population: 0,
      troops: 0,
    });

    const p2Designs = await ShipDesignsRepo.getForPlayer(2);
    const ftlDesign = p2Designs.find((d) => d.name === 'Interstellar Troop Transport')!;
    const regularDesign = p2Designs.find((d) => d.name === 'Troop Transport')!;
    expect(ftlDesign).toBeDefined();
    expect(regularDesign).toBeDefined();

    const ftlShip = await ShipsRepo.insert({
      name: 'FTL Troop Ship',
      owner_id: 2,
      design_id: ftlDesign.id,
      location_type: 'planet',
      location_id: earth.id,
      dest_star_id: null,
      transit_progress: 0,
      origin_x: null,
      origin_y: null,
      hp: 20,
      max_hp: 20,
      is_retreating: false,
      fleet_id: null,
      troops: 1,
    });
    const regularShip = await ShipsRepo.insert({
      name: 'Regular Troop Ship',
      owner_id: 2,
      design_id: regularDesign.id,
      location_type: 'planet',
      location_id: earth.id,
      dest_star_id: null,
      transit_progress: 0,
      origin_x: null,
      origin_y: null,
      hp: 10,
      max_hp: 10,
      is_retreating: false,
      fleet_id: null,
      troops: 1,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 2 },
    });
    expect(res.statusCode).toBe(200);

    const survivingFtl = await ShipsRepo.getById(ftlShip.id);
    expect(survivingFtl).not.toBeNull();
    expect(survivingFtl?.troops).toBe(0);
    expect(survivingFtl?.location_type).toBe('star');
    expect(survivingFtl?.location_id).toBe(earth.star_id);
    expect(survivingFtl?.fleet_id).toBeNull();
    expect(await ShipsRepo.getById(regularShip.id)).toBeNull();

    const updatedEarth = await PlanetsRepo.getById(earth.id);
    expect(updatedEarth?.owner_id).toBe(2);
  });

  it('keeps FTL troop ships as empty hulls when the invasion fails', async () => {
    const earth = (await PlanetsRepo.getByOwner(1))[0];
    await PlanetsRepo.update({
      ...earth,
      population: 5,
      troops: 10,
    });

    const p2Designs = await ShipDesignsRepo.getForPlayer(2);
    const ftlDesign = p2Designs.find((d) => d.name === 'Interstellar Troop Transport')!;
    const regularDesign = p2Designs.find((d) => d.name === 'Troop Transport')!;

    const ftlShip = await ShipsRepo.insert({
      name: 'FTL Troop Ship',
      owner_id: 2,
      design_id: ftlDesign.id,
      location_type: 'planet',
      location_id: earth.id,
      dest_star_id: null,
      transit_progress: 0,
      origin_x: null,
      origin_y: null,
      hp: 20,
      max_hp: 20,
      is_retreating: false,
      fleet_id: null,
      troops: 1,
    });
    const regularShip = await ShipsRepo.insert({
      name: 'Regular Troop Ship',
      owner_id: 2,
      design_id: regularDesign.id,
      location_type: 'planet',
      location_id: earth.id,
      dest_star_id: null,
      transit_progress: 0,
      origin_x: null,
      origin_y: null,
      hp: 10,
      max_hp: 10,
      is_retreating: false,
      fleet_id: null,
      troops: 1,
    });

    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 2 },
    });
    expect(res.statusCode).toBe(200);

    const survivingFtl = await ShipsRepo.getById(ftlShip.id);
    expect(survivingFtl).not.toBeNull();
    expect(survivingFtl?.troops).toBe(0);
    expect(survivingFtl?.location_type).toBe('star');
    expect(survivingFtl?.location_id).toBe(earth.star_id);
    expect(survivingFtl?.fleet_id).toBeNull();
    expect(await ShipsRepo.getById(regularShip.id)).toBeNull();

    const updatedEarth = await PlanetsRepo.getById(earth.id);
    expect(updatedEarth?.owner_id).toBe(1);
  });

  it('returns empty ships orbiting a planet to star level', async () => {
    const earth = (await PlanetsRepo.getByOwner(1))[0];
    const p2Designs = await ShipDesignsRepo.getForPlayer(2);
    const ftlDesign = p2Designs.find((d) => d.name === 'Interstellar Troop Transport')!;
    const p1WarshipDesign = await ShipDesignsRepo.create('Warship', 'tiny', ['weapon_laser'], 1);

    await ShipsRepo.insert({
      name: 'P1 Guard',
      owner_id: 1,
      design_id: p1WarshipDesign.id,
      location_type: 'star',
      location_id: earth.star_id,
      dest_star_id: null,
      transit_progress: 0,
      origin_x: null,
      origin_y: null,
      hp: 20,
      max_hp: 20,
      is_retreating: false,
      fleet_id: null,
    });

    const emptyShip = await ShipsRepo.insert({
      name: 'Empty Orbiter',
      owner_id: 2,
      design_id: ftlDesign.id,
      location_type: 'planet',
      location_id: earth.id,
      dest_star_id: null,
      transit_progress: 0,
      origin_x: null,
      origin_y: null,
      hp: 20,
      max_hp: 20,
      is_retreating: false,
      fleet_id: null,
      troops: 0,
    });

    const body = await advanceTurnThroughOffers(app, 2);
    expect(body.turn).toBeGreaterThan(0);

    const returned = await ShipsRepo.getById(emptyShip.id);
    expect(returned?.location_type).toBe('star');
    expect(returned?.location_id).toBe(earth.star_id);
  });

  it('returns loaded troop ships orbiting own planets to star level', async () => {
    const newEden = (await PlanetsRepo.getByOwner(2))[0];
    const p2Designs = await ShipDesignsRepo.getForPlayer(2);
    const ftlDesign = p2Designs.find((d) => d.name === 'Interstellar Troop Transport')!;

    const ownOrbitShip = await ShipsRepo.insert({
      name: 'Own Orbit Trooper',
      owner_id: 2,
      design_id: ftlDesign.id,
      location_type: 'planet',
      location_id: newEden.id,
      dest_star_id: null,
      transit_progress: 0,
      origin_x: null,
      origin_y: null,
      hp: 20,
      max_hp: 20,
      is_retreating: false,
      fleet_id: null,
      troops: 1,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 2 },
    });
    expect(res.statusCode).toBe(200);

    const returned = await ShipsRepo.getById(ownOrbitShip.id);
    expect(returned?.location_type).toBe('star');
    expect(returned?.location_id).toBe(newEden.star_id);
  });

  it('does not invade with an empty interstellar troop ship', async () => {
    const earth = (await PlanetsRepo.getByOwner(1))[0];
    await PlanetsRepo.update({
      ...earth,
      population: 0,
      troops: 0,
    });

    const p2Designs = await ShipDesignsRepo.getForPlayer(2);
    const ftlDesign = p2Designs.find((d) => d.name === 'Interstellar Troop Transport')!;
    const ftlShip = await ShipsRepo.insert({
      name: 'Empty FTL Troop Ship',
      owner_id: 2,
      design_id: ftlDesign.id,
      location_type: 'planet',
      location_id: earth.id,
      dest_star_id: null,
      transit_progress: 0,
      origin_x: null,
      origin_y: null,
      hp: 20,
      max_hp: 20,
      is_retreating: false,
      fleet_id: null,
      troops: 0,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 2 },
    });
    expect(res.statusCode).toBe(200);

    const updatedEarth = await PlanetsRepo.getById(earth.id);
    expect(updatedEarth?.owner_id).toBe(1);
    expect((await ShipsRepo.getById(ftlShip.id))?.troops).toBe(0);
  });
});
