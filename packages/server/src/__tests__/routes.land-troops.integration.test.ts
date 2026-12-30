/**
 * Integration tests for land_troops route.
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
  PlanetsRepo,
  PlayersRepo,
} from './integrationFixtures.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';

// ================================================================
// POST /api/land_troops
// ================================================================

describe('POST /api/land_troops', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let starId: number;
  let enemyPlanetId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await PlayersRepo.createPlayers(3);
    await ShipDesignsRepo.copyDefaultsForPlayer(1);
    await ShipDesignsRepo.copyDefaultsForPlayer(2);
    await ShipDesignsRepo.copyDefaultsForPlayer(3);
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
    await PlanetsRepo.insertMany([
      {
        star_id: star.id,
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
        star_id: star.id,
        name: 'Enemy',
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
    const planets = await PlanetsRepo.getByStarId(star.id);
    const enemyPlanet = planets.find((p) => p.owner_id === 2)!;
    enemyPlanetId = enemyPlanet.id;
  });

  afterEach(async () => {
    await app.close();
    await currentPool.close();
  });

  it('returns 400 without currentPlayer', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/land_troops',
      payload: { ship_ids: [1], dest_planet_id: enemyPlanetId },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 without dest_planet_id', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/land_troops',
      payload: { currentPlayer: 1, ship_ids: [1] },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 without ship_ids', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/land_troops',
      payload: { currentPlayer: 1, dest_planet_id: enemyPlanetId },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 with empty ship_ids', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/land_troops',
      payload: { currentPlayer: 1, dest_planet_id: enemyPlanetId, ship_ids: [] },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 for non-existent planet', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/land_troops',
      payload: { currentPlayer: 1, dest_planet_id: 99999, ship_ids: [1] },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 for unowned planet', async () => {
    await PlanetsRepo.insertMany([
      {
        star_id: starId,
        name: 'Neutral',
        environment: 'desert',
        size: 'small',
        special: 'none',
        max_pop: 4,
        owner_id: null,
        population: 0,
        industry: 0,
        troops: 0,
      },
    ]);
    const planets = await PlanetsRepo.getByStarId(starId);
    const neutral = planets.find((p) => p.owner_id === null)!;

    const res = await app.inject({
      method: 'POST',
      url: '/api/land_troops',
      payload: { currentPlayer: 1, dest_planet_id: neutral.id, ship_ids: [1] },
    });
    expect(res.statusCode).toBe(400);
  });

  it('returns 400 for own planet', async () => {
    const planets = await PlanetsRepo.getByStarId(starId);
    const ownPlanet = planets.find((p) => p.owner_id === 1)!;

    const res = await app.inject({
      method: 'POST',
      url: '/api/land_troops',
      payload: { currentPlayer: 1, dest_planet_id: ownPlanet.id, ship_ids: [1] },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/own planet/i);
  });

  it('returns 400 when enemy combat ships present at star system', async () => {
    // P2 armed ship at enemy star system
    const p2Designs = await ShipDesignsRepo.getForPlayer(2);
    const p2Design = p2Designs.find((d) => d.components.includes('weapon_laser')) ?? p2Designs[0];
    // If no weapon, create one
    let armedDesign = p2Design;
    if (!p2Design.components.includes('weapon_laser')) {
      armedDesign = await ShipDesignsRepo.create('P2 Fighter', 'tiny', ['weapon_laser'], 2);
    }
    await ShipsRepo.insert({
      name: 'P2 Defender',
      owner_id: 2,
      design_id: armedDesign.id,
      location_type: 'star',
      location_id: starId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 10,
      max_hp: 10,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/land_troops',
      payload: { currentPlayer: 1, dest_planet_id: enemyPlanetId, ship_ids: [1] },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/combat ships/i);
  });

  it('allows landing when only an allied armed ship is present at the star', async () => {
    await TreatiesRepo.createOrReplace(1, 3, 'alliance', 1, 1);
    const p3Designs = await ShipDesignsRepo.getForPlayer(3);
    const p3Armed = p3Designs.find((d) => d.components.includes('weapon_laser'))!;
    await ShipsRepo.insert({
      name: 'P3 Ally Fighter',
      owner_id: 3,
      design_id: p3Armed.id,
      location_type: 'star',
      location_id: starId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 10,
      max_hp: 10,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const troopDesign = await ShipDesignsRepo.create('Troop Transport', 'tiny', ['troop_pod'], 1);
    const troopShip = await ShipsRepo.insert({
      name: 'P1 Troop Transport',
      owner_id: 1,
      design_id: troopDesign.id,
      location_type: 'star',
      location_id: starId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 10,
      max_hp: 10,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/land_troops',
      payload: {
        currentPlayer: 1,
        dest_planet_id: enemyPlanetId,
        ship_ids: [troopShip.id],
      },
    });
    expect(res.statusCode).toBe(200);
  });

  it('rejects landing when a third-party opponent armed ship is present at the star', async () => {
    const p3Designs = await ShipDesignsRepo.getForPlayer(3);
    const p3Armed = p3Designs.find((d) => d.components.includes('weapon_laser'))!;
    await ShipsRepo.insert({
      name: 'P3 Hostile Fighter',
      owner_id: 3,
      design_id: p3Armed.id,
      location_type: 'star',
      location_id: starId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 10,
      max_hp: 10,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const troopDesign = await ShipDesignsRepo.create('Troop Transport', 'tiny', ['troop_pod'], 1);
    const troopShip = await ShipsRepo.insert({
      name: 'P1 Troop Transport',
      owner_id: 1,
      design_id: troopDesign.id,
      location_type: 'star',
      location_id: starId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 10,
      max_hp: 10,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/land_troops',
      payload: {
        currentPlayer: 1,
        dest_planet_id: enemyPlanetId,
        ship_ids: [troopShip.id],
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/combat ships/i);
  });

  it('allows landing when attacker has an attack order targeting the defender', async () => {
    const p2Designs = await ShipDesignsRepo.getForPlayer(2);
    const p2Armed = p2Designs.find((d) => d.components.includes('weapon_laser'))!;
    await ShipsRepo.insert({
      name: 'P2 Defender',
      owner_id: 2,
      design_id: p2Armed.id,
      location_type: 'star',
      location_id: starId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 10,
      max_hp: 10,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const p1Designs = await ShipDesignsRepo.getForPlayer(1);
    const p1Armed = p1Designs.find((d) => d.components.includes('weapon_laser'))!;
    const troopDesign = p1Designs.find((d) => d.components.includes('troop_pod'))!;
    const armedShip = await ShipsRepo.insert({
      name: 'P1 Destroyer',
      owner_id: 1,
      design_id: p1Armed.id,
      location_type: 'star',
      location_id: starId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 10,
      max_hp: 10,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });
    const troopShip = await ShipsRepo.insert({
      name: 'P1 Troop Transport',
      owner_id: 1,
      design_id: troopDesign.id,
      location_type: 'star',
      location_id: starId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 10,
      max_hp: 10,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });
    await ShipsRepo.setAttackTargets([armedShip.id, troopShip.id], '2');

    const res = await app.inject({
      method: 'POST',
      url: '/api/land_troops',
      payload: { currentPlayer: 1, dest_planet_id: enemyPlanetId, ship_ids: [troopShip.id] },
    });
    expect(res.statusCode).toBe(200);
    const moved = await ShipsRepo.getById(troopShip.id);
    expect(moved?.location_type).toBe('planet');
    expect(moved?.location_id).toBe(enemyPlanetId);
  });

  it('rejects landing when attacker attack order excludes the defender', async () => {
    const p2Designs = await ShipDesignsRepo.getForPlayer(2);
    const p2Armed = p2Designs.find((d) => d.components.includes('weapon_laser'))!;
    await ShipsRepo.insert({
      name: 'P2 Defender',
      owner_id: 2,
      design_id: p2Armed.id,
      location_type: 'star',
      location_id: starId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 10,
      max_hp: 10,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const p1Designs = await ShipDesignsRepo.getForPlayer(1);
    const p1Armed = p1Designs.find((d) => d.components.includes('weapon_laser'))!;
    const troopDesign = p1Designs.find((d) => d.components.includes('troop_pod'))!;
    const armedShip = await ShipsRepo.insert({
      name: 'P1 Destroyer',
      owner_id: 1,
      design_id: p1Armed.id,
      location_type: 'star',
      location_id: starId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 10,
      max_hp: 10,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });
    const troopShip = await ShipsRepo.insert({
      name: 'P1 Troop Transport',
      owner_id: 1,
      design_id: troopDesign.id,
      location_type: 'star',
      location_id: starId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 10,
      max_hp: 10,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });
    await ShipsRepo.setAttackTargets([armedShip.id, troopShip.id], '');

    const res = await app.inject({
      method: 'POST',
      url: '/api/land_troops',
      payload: { currentPlayer: 1, dest_planet_id: enemyPlanetId, ship_ids: [troopShip.id] },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/combat ships/i);
  });

  it('returns 400 when no valid troop ships can be moved', async () => {
    const designs = await ShipDesignsRepo.getForPlayer(1);
    const scoutDesign = designs.find((d) => d.name === 'Scout')!;
    const ship = await ShipsRepo.insert({
      name: 'Scout',
      owner_id: 1,
      design_id: scoutDesign.id,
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
      url: '/api/land_troops',
      payload: { currentPlayer: 1, dest_planet_id: enemyPlanetId, ship_ids: [ship.id] },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/valid troop ships/i);
  });

  it('moves troop ships to orbit enemy planet', async () => {
    // Create troop transport for P1 (tiny hull with troop_pod)
    const troopDesign = await ShipDesignsRepo.create('Troop Transport', 'tiny', ['troop_pod'], 1);
    const ship = await ShipsRepo.insert({
      name: 'Troop Transport',
      owner_id: 1,
      design_id: troopDesign.id,
      location_type: 'star',
      location_id: starId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 10,
      max_hp: 10,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/land_troops',
      payload: { currentPlayer: 1, dest_planet_id: enemyPlanetId, ship_ids: [ship.id] },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.message).toMatch(/ship/i);
    expect(body.ship_ids).toContain(ship.id);

    // Verify ship is now at the enemy planet
    const updated = await ShipsRepo.getById(ship.id);
    expect(updated?.location_type).toBe('planet');
    expect(updated?.location_id).toBe(enemyPlanetId);
  });

  it('rejects empty troop ships', async () => {
    const troopDesign = await ShipDesignsRepo.create('Troop Transport', 'tiny', ['troop_pod'], 1);
    const ship = await ShipsRepo.insert({
      name: 'Empty Transport',
      owner_id: 1,
      design_id: troopDesign.id,
      location_type: 'star',
      location_id: starId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 10,
      max_hp: 10,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
      troops: 0,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/land_troops',
      payload: { currentPlayer: 1, dest_planet_id: enemyPlanetId, ship_ids: [ship.id] },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toMatch(/empty/i);
  });

  it('skips ships in transit', async () => {
    const troopDesign = await ShipDesignsRepo.create('Troop Transport', 'tiny', ['troop_pod'], 1);
    const [star2] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Beta',
        x: 0.5,
        y: 0.5,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);

    const transitShip = await ShipsRepo.insert({
      name: 'Transit',
      owner_id: 1,
      design_id: troopDesign.id,
      location_type: 'transit',
      location_id: starId,
      dest_star_id: star2.id,
      transit_progress: 0.5,
      hp: 10,
      max_hp: 10,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/land_troops',
      payload: { currentPlayer: 1, dest_planet_id: enemyPlanetId, ship_ids: [transitShip.id] },
    });
    expect(res.statusCode).toBe(400);
  });
});
