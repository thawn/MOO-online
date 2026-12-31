import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { computeMeanNextLevelCost, standingDeltaFromResearch } from '@mooo/shared';
import type { GameStateResponse } from '@mooo/shared';
import { createTestDb } from './testDb.js';
import { buildApp, PlanetsRepo, PlayersRepo, seedMinimalGame } from './integrationFixtures.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';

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

describe('next_turn joint research agreement', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeEach(async () => {
    currentPool = createTestDb();
    app = await buildApp();
    await seedMinimalGame();
    const [planet1] = await PlanetsRepo.getByOwner(1);
    const [planet2] = await PlanetsRepo.getByOwner(2);
    await PlanetsRepo.updateColumn(planet2.id, 'star_id', planet1.star_id);
    await currentPool.execute(
      'UPDATE planets SET industryResources = 50, researchResources = 50, shipResources = 0, defenseResources = 0, ecoResources = 0'
    );
    await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 1, 1);
    await TreatiesRepo.createOrReplace(1, 2, 'joint_research', 1, 1);
  });

  afterEach(async () => {
    await app.close();
    currentPool.close();
  });

  it('adds bonus research, exposes the generated RP, and improves standing', async () => {
    const startingPoints = (await PlayersRepo.getById(1))!.research_points;
    const res = await app.inject({
      method: 'POST',
      url: '/api/next_turn',
      payload: { currentPlayer: 1 },
    });

    expect(res.statusCode).toBe(200);
    const state = res.json() as GameStateResponse;
    const base = state.research.baseResearchPerTurn ?? 0;
    const joint = state.research.jointResearchBonusPerTurn ?? 0;

    expect(base).toBeGreaterThan(0);
    expect(joint).toBeCloseTo(base * 0.75);
    expect(state.research.researchPerTurn).toBeCloseTo(base + joint);
    expect(state.jointResearchBonusByPlanet).toBeDefined();
    expect(
      Object.values(state.jointResearchBonusByPlanet ?? {}).reduce((a, b) => a + b, 0)
    ).toBeCloseTo(joint);

    const player = await PlayersRepo.getById(1);
    expect(player!.research_points).toBeCloseTo(startingPoints + base + joint);

    const dip = state.diplomaticStates.find((d) => d.opponentId === 2)!;
    expect(dip.jointResearchActive).toBe(true);
    expect(dip.ownJointResearchBonus).toBeCloseTo(joint);
    expect(dip.partnerJointResearchBonus).toBeGreaterThan(0);

    const allTechs = await TechRepo.getAll();
    const meanCost = computeMeanNextLevelCost(allTechs, {
      industry: 0,
      research: 0,
      defense: 0,
      planetology: 0,
      propulsion: 0,
      sociology: 0,
    });
    const expectedStanding = standingDeltaFromResearch(joint, meanCost);
    expect(await DiplomaticStatesRepo.getStanding(1, 2)).toBeCloseTo(expectedStanding);
    expect(await DiplomaticStatesRepo.getStanding(2, 1)).toBeGreaterThan(0);
  });
});
