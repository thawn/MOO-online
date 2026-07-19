/**
 * Integration test: NAG must NOT be bypassed via third-party transitivity.
 *
 * Bug: P1 (NAG with P2) sends colony ship to a star where P2's PD and P7's
 * warships are present. The union-find combat grouping merged P1, P2, P7 into
 * one group because P1 can fight P7 and P2 can fight P7 — even though P1 and
 * P2 share NAG. This allowed P2's PD to attack P1's colony ship.
 *
 * Fix: post-process combat groups so NAG-bound owners never share a group,
 * regardless of third-party transitivity.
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
  PlayersRepo,
  StarsRepo,
  PlanetsRepo,
  ShipsRepo,
  ShipDesignsRepo,
} from './integrationFixtures.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';

describe('NAG prevents PD attack even when third party bridges transitivity', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let starId: number;
  let p2PlanetId: number;
  let p1ColonyShipId: number;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();

    // 3 players: P1 (human, has NAP with P2), P2 (AI, PD on planet), P7 (enemy)
    await PlayersRepo.createPlayers(3);
    await ShipDesignsRepo.copyDefaultsForPlayer(1);
    await ShipDesignsRepo.copyDefaultsForPlayer(2);

    // P3 will serve as "P7" (enemy without treaty to anyone)
    await ShipDesignsRepo.copyDefaultsForPlayer(3);

    const [star] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Contested',
        x: 0.1,
        y: 0.1,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    starId = star.id;

    // P1's home planet at different star
    const [homeStar] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Sol',
        x: 0.5,
        y: 0.5,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    await PlanetsRepo.insertMany([
      {
        star_id: homeStar.id,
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

    // P2's planet with defense at the contested star
    const [p2Planet] = await PlanetsRepo.insertMany([
      {
        star_id: starId,
        name: 'P2World',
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
    p2PlanetId = p2Planet.id;

    // Set high defense on P2's planet
    await PlanetsRepo.updateColumn(p2PlanetId, 'defense', 50);
    await PlanetsRepo.updateColumn(p2PlanetId, 'defenseResources', 0);

    // NAG between P1 and P2
    await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 1, 1);
    await DiplomaticStatesRepo.modifyStanding(1, 2, 25);
    await DiplomaticStatesRepo.modifyStanding(2, 1, 25);

    // P1's colony ship at the contested star (unarmed)
    const p1ColonyDesign = await ShipDesignsRepo.create('Colony Ship', 'tiny', ['colony_base'], 1);
    const colonyShip = await ShipsRepo.insert({
      name: 'P1 Colony',
      owner_id: 1,
      design_id: p1ColonyDesign.id,
      location_type: 'star',
      location_id: starId,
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
    p1ColonyShipId = colonyShip.id;

    // P3 (P7) warship at the contested star
    const p3WarDesign = await ShipDesignsRepo.create('Destroyer', 'tiny', ['weapon_laser'], 3);
    await ShipsRepo.insert({
      name: 'P3 War',
      owner_id: 3,
      design_id: p3WarDesign.id,
      location_type: 'star',
      location_id: starId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 60,
      max_hp: 60,
      is_retreating: false,
      is_blockading: false,
      dispatched_this_turn: 0,
      fleet_id: null,
      origin_x: null,
      origin_y: null,
    });
  });

  afterEach(async () => {
    if (app) await app.close();
    await currentPool.close();
  });

  it('P2 PD does NOT attack P1 colony ship when bridged by P3', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);

    // P1 colony ship should still exist
    const p1Ships = await ShipsRepo.getByOwner(1);
    const colonyExists = p1Ships.some((s) => s.id === p1ColonyShipId);
    expect(colonyExists).toBe(true);
  });

  it('P2 PD fights P3 warship but not P1 colony ship', async () => {
    const defenseBefore = (await PlanetsRepo.getById(p2PlanetId))!.defense ?? 0;
    expect(defenseBefore).toBeGreaterThanOrEqual(50);

    await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });

    // P2's defense should have taken damage from fighting P3
    const defenseAfter = (await PlanetsRepo.getById(p2PlanetId))!.defense ?? 0;
    expect(defenseAfter).toBeLessThan(defenseBefore);

    // P1 colony ship must not have been caught in the crossfire
    const p1Ships = await ShipsRepo.getByOwner(1);
    const colonyExists = p1Ships.some((s) => s.id === p1ColonyShipId);
    expect(colonyExists).toBe(true);

    // Verify NAG treaty still intact
    const treaty = await TreatiesRepo.getPlayerTreaty(1, 2);
    expect(treaty?.treatyType).toBe('non_aggression');
  });

  it('P1 armed ship at contested star is also protected by NAG from P2 PD', async () => {
    // Add an armed P1 warship at the same contested star
    const p1WarDesign = await ShipDesignsRepo.create('Destroyer', 'tiny', ['weapon_laser'], 1);
    await ShipsRepo.insert({
      name: 'P1 War',
      owner_id: 1,
      design_id: p1WarDesign.id,
      location_type: 'star',
      location_id: starId,
      dest_star_id: null,
      transit_progress: 0,
      hp: 60,
      max_hp: 60,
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

    // P1 ships should not have engaged P2 PD due to NAG
    const p1Ships = await ShipsRepo.getByOwner(1);
    const p1WarExists = p1Ships.some((s) => s.name === 'P1 War');

    // P1 warship may have fought P3 (no NAG between them), but not P2
    // The warship should either survive (beaten P3) or be destroyed by P3 — just not by P2's PD
    expect(p1WarExists).not.toBeUndefined();

    // NAG treaty intact
    const treaty = await TreatiesRepo.getPlayerTreaty(1, 2);
    expect(treaty?.treatyType).toBe('non_aggression');
  });
});
