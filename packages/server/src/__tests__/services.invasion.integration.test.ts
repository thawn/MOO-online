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

import {
  seedCombatArenaDb,
  PlayersRepo,
  PlanetsRepo,
  ShipsRepo,
  ShipDesignsRepo,
  StarsRepo,
} from './integrationFixtures.js';
import { resolveInvasion } from '../services/invasion.js';
import { loadConfigSnapshot } from '../services/configSnapshot.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { treatyKey } from '../services/treaties.js';

async function runInvasion() {
  const [config, planets, players, stars, designs, treaties] = await Promise.all([
    loadConfigSnapshot(),
    PlanetsRepo.getAll(),
    PlayersRepo.getAll(),
    StarsRepo.getAll(),
    ShipDesignsRepo.getAll(),
    TreatiesRepo.getAll(),
  ]);
  const treatyMap = new Map(
    treaties.map((record) => [treatyKey(record.player1Id, record.player2Id), record.treatyType])
  );
  return resolveInvasion(
    planets,
    players,
    new Map(players.map((p) => [p.id, p])),
    stars,
    new Map(stars.map((s) => [s.id, s])),
    new Map(designs.map((d) => [d.id, d])),
    config.componentConfigs,
    new Map(players.map((p) => [p.id, {}])),
    treatyMap
  );
}

describe('resolveInvasion blockers', () => {
  let starId: number;
  let enemyPlanetId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    const star = await seedCombatArenaDb(3);
    starId = star.id;
    await ShipDesignsRepo.copyDefaultsForPlayer(1);
    await ShipDesignsRepo.copyDefaultsForPlayer(2);
    await ShipDesignsRepo.copyDefaultsForPlayer(3);
    const planets = await PlanetsRepo.getAll();
    enemyPlanetId = planets.find((p) => p.owner_id === 2)!.id;

    const troopDesign = await ShipDesignsRepo.create('P1 Troops', 'tiny', ['troop_pod'], 1);
    await ShipsRepo.insert({
      name: 'P1 Troop Transport',
      owner_id: 1,
      design_id: troopDesign.id,
      location_type: 'planet',
      location_id: enemyPlanetId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 10,
      max_hp: 10,
      is_retreating: false,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
      troops: 100,
    });
  });

  afterEach(() => {
    currentPool.close();
  });

  it('resolves ground combat when only an allied warship is present', async () => {
    await TreatiesRepo.createOrReplace(1, 3, 'alliance', 1, 1);
    const armedDesign = await ShipDesignsRepo.create(
      'P3 Ally Fighter',
      'tiny',
      ['weapon_laser'],
      3
    );
    await ShipsRepo.insert({
      name: 'P3 Ally Fighter',
      owner_id: 3,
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

    const battles = await runInvasion();
    expect(battles).toHaveLength(1);
    expect(battles[0].attackerWon).toBe(true);
    const planet = await PlanetsRepo.getById(enemyPlanetId);
    expect(planet?.owner_id).toBe(1);
  });

  it('ignores an allied blockade at the target star', async () => {
    await TreatiesRepo.createOrReplace(1, 3, 'alliance', 1, 1);
    const armedDesign = await ShipDesignsRepo.create(
      'P3 Ally Fighter',
      'tiny',
      ['weapon_laser'],
      3
    );
    await ShipsRepo.insert({
      name: 'P3 Allied Blockader',
      owner_id: 3,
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
      is_blockading: true,
    });

    const battles = await runInvasion();
    expect(battles).toHaveLength(1);
    const planet = await PlanetsRepo.getById(enemyPlanetId);
    expect(planet?.owner_id).toBe(1);
  });

  it('skips ground combat when an opponent warship is present at the star', async () => {
    const armedDesign = await ShipDesignsRepo.create('P3 Fighter', 'tiny', ['weapon_laser'], 3);
    await ShipsRepo.insert({
      name: 'P3 Fighter',
      owner_id: 3,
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

    const battles = await runInvasion();
    expect(battles).toHaveLength(0);
    const planet = await PlanetsRepo.getById(enemyPlanetId);
    expect(planet?.owner_id).toBe(2);
  });
});
