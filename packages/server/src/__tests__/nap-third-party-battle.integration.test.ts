/**
 * Integration test: NAG pact must not be broken by battles with a third party.
 *
 * Scenario: Player 1 (human) has a NAG with player 2. Player 1 fights
 * player 3. After next_turn, the NAG with player 2 must remain intact.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTestDb } from './testDb.js';
import { buildApp, PlayersRepo, ShipsRepo, ShipDesignsRepo } from './integrationFixtures.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';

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

describe('NAG pact survival — third-party battle must not break it', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();

    // 3 players: P1 (human), P2 (AI with NAG), P3 (AI enemy)
    await PlayersRepo.createPlayers(3);
    await ShipDesignsRepo.copyDefaultsForPlayer(1);
    await ShipDesignsRepo.copyDefaultsForPlayer(2);
    await ShipDesignsRepo.copyDefaultsForPlayer(3);

    // star1: P1's home
    // star2: P2's home (far away)
    // star3: P3's home — close to P1 for combat
    const [star1, star2, star3] = await StarsRepo.insertMany([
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
        x: 0.5,
        y: 0.5,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
      {
        type: 'yellow',
        name: 'Vega',
        x: 0.13,
        y: 0.1,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);

    await PlanetsRepo.insertMany([
      {
        star_id: star1.id,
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
        star_id: star2.id,
        name: 'Eden',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: 2,
        population: 2,
        industry: 50,
        troops: 0,
      },
      {
        star_id: star3.id,
        name: 'Mars',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: 3,
        population: 2,
        industry: 50,
        troops: 0,
      },
    ]);

    // NAG between P1 and P2 with solid standing (well above threshold)
    await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 1, 1);
    // Both directions at +25 — well above NAG threshold of +10
    await DiplomaticStatesRepo.modifyStanding(1, 2, 25);
    await DiplomaticStatesRepo.modifyStanding(2, 1, 25);

    // Combat: P1's ship vs P3's ship at star3
    const designs1 = await ShipDesignsRepo.getForPlayer(1);
    const p1Destroyer = designs1.find((d) => d.name === 'Destroyer')!;

    const designs3 = await ShipDesignsRepo.getForPlayer(3);
    const p3Destroyer = designs3.find((d) => d.name === 'Destroyer')!;

    await ShipsRepo.insert({
      name: 'P1WarShip',
      owner_id: 1,
      design_id: p1Destroyer.id,
      location_type: 'star',
      location_id: star3.id,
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

    await ShipsRepo.insert({
      name: 'P3DefShip',
      owner_id: 3,
      design_id: p3Destroyer.id,
      location_type: 'star',
      location_id: star3.id,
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
    await app.close();
    currentPool.close();
  });

  function findTreaty(body: any, opponentId: number) {
    return (body.diplomaticStates || []).find((d: any) => d.opponentId === opponentId);
  }

  it('NAG with player 2 survives after P1 fights player 3', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);

    const p2Diplo = findTreaty(body, 2);
    expect(p2Diplo).toBeDefined();
    expect(p2Diplo.treaty).toBe('non_aggression');
  });

  it('NAG standing is only affected by passive decay, not by third-party combat', async () => {
    const initialStanding = await DiplomaticStatesRepo.getStanding(1, 2);
    expect(initialStanding).toBe(25);

    await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });

    // After one turn, passive decay: 25 * 0.99 = 24.75 → round1 = 24.8
    const afterStanding = await DiplomaticStatesRepo.getStanding(1, 2);
    expect(afterStanding).toBeCloseTo(24.8, 1);

    // The treaty should still be active
    const treaty = await TreatiesRepo.getPlayerTreaty(1, 2);
    expect(treaty?.treatyType).toBe('non_aggression');
  });

  it('AI player with NAG does NOT break pact when opponent fights someone else', async () => {
    // Verify the treaty exists before next_turn
    const treaty = await TreatiesRepo.getPlayerTreaty(1, 2);
    expect(treaty).toBeDefined();

    // Trigger next_turn (AI for P2 and P3 will run, combat between P1 and P3)
    await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });

    // Treaty should still exist — AI P2 must not have broken it
    const afterTreaty = await TreatiesRepo.getPlayerTreaty(1, 2);
    expect(afterTreaty?.treatyType).toBe('non_aggression');
  });
});
