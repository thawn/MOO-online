import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { calculateResearchOutput, computeMinEcoPct, calculatePlanetStats } from '@mooo/shared';
import type {
  ApiResearchState,
  GameStateResponse,
  StoreResearchResponse,
  Tech,
} from '@mooo/shared';
import { buildApp, PlanetsRepo, PlayersRepo, seedMinimalGame } from './integrationFixtures.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { grantTechToPlayer } from '../services/techEffects.js';
import { getTestPool } from './testDb.js';

vi.mock('../galaxy/generator.js', () => ({
  generateGalaxy: vi.fn(),
}));

describe('joint research projection consistency', () => {
  let app: Awaited<ReturnType<typeof buildApp>>;
  let player1PlanetId: number;
  let player2PlanetId: number;
  let computing: Tech;

  beforeEach(async () => {
    app = await buildApp();
    await seedMinimalGame();
    const [p1] = await PlanetsRepo.getByOwner(1);
    const [p2] = await PlanetsRepo.getByOwner(2);
    player1PlanetId = p1.id;
    player2PlanetId = p2.id;
    await PlanetsRepo.updateColumn(p2.id, 'star_id', p1.star_id);
    await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 1, 1);
    await TreatiesRepo.createOrReplace(1, 2, 'joint_research', 1, 1);
    await DiplomaticStatesRepo.ensureExists(1, 2);

    const techs = await TechRepo.getAll();
    computing = techs.find((t) => t.name === 'Computing')!;
    await grantTechToPlayer(1, computing);
    await grantTechToPlayer(2, computing);
  });

  afterEach(async () => {
    await app.close();
  });

  it('uses projected planets for base and joint research in the fallback research state', async () => {
    await PlayersRepo.updateColumnForOwner(1, 1, 'governors_enabled', 1);
    await getTestPool().execute(
      `UPDATE planets SET governor = 'research', population = 6,
        researchResources = 0, industryResources = 0, shipResources = 0,
        defenseResources = 0, ecoResources = 0 WHERE id = ?`,
      [player1PlanetId]
    );

    const res = await app.inject({
      method: 'POST',
      url: '/api/store_research',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const research = (res.json() as StoreResearchResponse).research as ApiResearchState;

    expect(research.baseResearchPerTurn ?? 0).toBeGreaterThan(0);
    expect(research.jointResearchBonusPerTurn ?? 0).toBeCloseTo(
      (research.baseResearchPerTurn ?? 0) * 0.75
    );
  });

  it('uses projected partner planets and their tech bonuses in game state joint research', async () => {
    await PlayersRepo.updateColumnForOwner(2, 2, 'governors_enabled', 1);
    await getTestPool().execute(
      `UPDATE planets SET governor = 'research', population = 6,
        researchResources = 0, industryResources = 0, shipResources = 0,
        defenseResources = 0, ecoResources = 0 WHERE id = ?`,
      [player2PlanetId]
    );
    await PlanetsRepo.updateColumn(player1PlanetId, 'researchResources', 100);
    await getTestPool().execute(
      `UPDATE planets SET industryResources = 0, shipResources = 0,
        defenseResources = 0, ecoResources = 0 WHERE id = ?`,
      [player1PlanetId]
    );

    const res = await app.inject({
      method: 'POST',
      url: '/api/get_player_game_data',
      payload: { currentPlayer: 1 },
    });
    expect(res.statusCode).toBe(200);
    const state = res.json() as GameStateResponse;

    const planet2 = (await PlanetsRepo.getById(player2PlanetId))!;
    const player2 = (await PlayersRepo.getById(2))!;
    const techBonuses = { research: 1.2 };
    const stats = calculatePlanetStats(planet2, player2, state.config.planetSpecials, techBonuses);
    const minEco = Math.min(100, Math.max(0, computeMinEcoPct(stats)));
    const projectedPlanet2 = {
      ...planet2,
      researchResources: 100 - minEco,
      ecoResources: minEco,
      industryResources: 0,
      shipResources: 0,
      defenseResources: 0,
    };
    const partnerOutput = calculateResearchOutput(
      projectedPlanet2,
      player2,
      state.config.planetSpecials,
      techBonuses
    );
    const dip = state.diplomaticStates.find((d) => d.opponentId === 2)!;
    expect(partnerOutput).toBeGreaterThan(0);
    expect(dip.partnerJointResearchBonus).toBeCloseTo(partnerOutput * 0.75);
    expect(state.research.baseResearchPerTurn ?? 0).toBeGreaterThan(0);
    expect(state.research.jointResearchBonusPerTurn ?? 0).toBeCloseTo(
      (state.research.baseResearchPerTurn ?? 0) * 0.75
    );
  });
});
