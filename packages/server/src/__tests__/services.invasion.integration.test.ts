import { describe, it, expect, beforeEach, vi } from 'vitest';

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
import { resolveGroundCombat } from '@mooo/shared';

async function runInvasion(techBonuses?: Map<number, Record<string, number>>) {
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
    techBonuses ?? new Map(players.map((p) => [p.id, {}])),
    treatyMap
  );
}

describe('resolveInvasion — stale star attack orders', () => {
  it("clears deployment and PD attack orders after capturing the defender's last planet at a star", async () => {
    const star = await seedCombatArenaDb(2);
    await ShipDesignsRepo.copyDefaultsForPlayer(1);
    await ShipDesignsRepo.copyDefaultsForPlayer(2);
    const planets = await PlanetsRepo.getAll();
    const enemyPlanet = planets.find((p) => p.owner_id === 2)!;
    await StarsRepo.updateColumn(star.id, 'deployment_target_star_id', 999);
    await StarsRepo.updateColumn(star.id, 'deployment_attack_targets', '1');
    await StarsRepo.setPdAttackTargets(star.id, 2, [1]);

    const troopDesign = await ShipDesignsRepo.create('P1 Troops', 'tiny', ['troop_pod'], 1);
    await ShipsRepo.insert({
      name: 'P1 Troop Transport',
      owner_id: 1,
      design_id: troopDesign.id,
      location_type: 'planet',
      location_id: enemyPlanet.id,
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

    const battles = await runInvasion();
    expect(battles).toHaveLength(1);
    expect(battles[0].attackerWon).toBe(true);
    expect(battles[0].planetPopulation).toBe(enemyPlanet.population);
    expect(battles[0].planetMaxPopulation).toBe(enemyPlanet.max_pop);
    expect((await PlanetsRepo.getById(enemyPlanet.id))?.owner_id).toBe(1);

    const starAfter = (await StarsRepo.getAll()).find((s) => s.id === star.id)!;
    expect(starAfter.deployment_target_star_id).toBeNull();
    expect(starAfter.deployment_attack_targets).toBeNull();
    expect(starAfter.pd_attack_targets ?? '').not.toContain('"2"');
  });
});

describe('resolveInvasion blockers', () => {
  let starId: number;
  let enemyPlanetId: number;

  beforeEach(async () => {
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

describe('resolveInvasion — troop_attack tech bonuses', () => {
  it('applies the attacker troop_attack multiplier exactly once in ground combat', async () => {
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
    try {
      const star = await seedCombatArenaDb(2);
      await ShipDesignsRepo.copyDefaultsForPlayer(1);
      await ShipDesignsRepo.copyDefaultsForPlayer(2);
      const planets = await PlanetsRepo.getAll();
      const enemyPlanet = planets.find((p) => p.owner_id === 2)!;
      await PlanetsRepo.updateColumn(enemyPlanet.id, 'troops', 1);

      const troopDesign = await ShipDesignsRepo.create('P1 Troops', 'tiny', ['troop_pod'], 1);
      await ShipsRepo.insert({
        name: 'P1 Troop Transport',
        owner_id: 1,
        design_id: troopDesign.id,
        location_type: 'planet',
        location_id: enemyPlanet.id,
        dest_star_id: null,
        transit_progress: 0,
        hp: 10,
        max_hp: 10,
        is_retreating: false,
        fleet_id: null,
        origin_x: null,
        origin_y: null,
        troops: 1,
      });

      const player1 = (await PlayersRepo.getById(1))!;
      const player2 = (await PlayersRepo.getById(2))!;
      const battles = await runInvasion(
        new Map<number, Record<string, number>>([
          [1, { troop_attack: 2 }],
          [2, {}],
        ])
      );
      expect(battles).toHaveLength(1);
      const expected = resolveGroundCombat(
        1,
        player1.troop_attack * 2,
        1,
        player2.troop_attack,
        0,
        () => 0.5
      );
      const doubled = resolveGroundCombat(
        1,
        player1.troop_attack * 2 * 2,
        1,
        player2.troop_attack,
        0,
        () => 0.5
      );
      expect(battles[0].attackerSurvivors).toBeCloseTo(expected.attackerSurvivors);
      expect(battles[0].defenderSurvivors).toBeCloseTo(expected.defenderSurvivors);
      expect(battles[0].attackerWon).toBe(expected.attackerWon);
      expect(expected.attackerSurvivors).not.toBeCloseTo(doubled.attackerSurvivors);
      expect(star.id).toBeGreaterThan(0);
    } finally {
      random.mockRestore();
    }
  });
});
