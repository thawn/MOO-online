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

const { buildAiGameState } = await import('../services/nextTurn/ai.js');
const { loadConfigSnapshot } = await import('../services/configSnapshot.js');
const { PlayersRepo } = await import('../db/repositories/PlayersRepo.js');
const { StarsRepo } = await import('../db/repositories/StarsRepo.js');
const { PlanetsRepo } = await import('../db/repositories/PlanetsRepo.js');
const { ShipDesignsRepo } = await import('../db/repositories/ShipDesignsRepo.js');
const { ExploredStarsRepo } = await import('../db/repositories/ExploredStarsRepo.js');
const { AiAttackCampaignsRepo } = await import('../db/repositories/AiAttackCampaignsRepo.js');

describe('buildAiGameState', () => {
  beforeEach(() => {
    currentPool = createTestDb();
  });

  afterEach(() => {
    currentPool?.close();
  });

  it('passes exploredStarIds into the AI game state', async () => {
    const players = await PlayersRepo.createPlayers(2);
    const [exploredStar, unexploredStar] = await StarsRepo.insertMany([
      {
        type: 'yellow',
        name: 'Sol',
        x: 0.1,
        y: 0.1,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
      {
        type: 'blue',
        name: 'Beta',
        x: 0.9,
        y: 0.9,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ]);
    await ExploredStarsRepo.markExplored(2, [exploredStar.id]);

    const aiPlayer = await PlayersRepo.getById(2);
    expect(aiPlayer).not.toBeNull();

    const config = await loadConfigSnapshot();
    const [stars, allDesigns, allPlanets] = await Promise.all([
      StarsRepo.getAll(),
      ShipDesignsRepo.getAll(),
      PlanetsRepo.getAll(),
    ]);
    const sharedConfig = {
      planetSpecials: config.planetSpecials,
      planetEnvironments: config.planetEnvironments,
      planetSizes: config.planetSizes,
      allTechs: config.allTechs,
      hullConfigs: config.hullConfigs,
      componentConfigs: config.componentConfigs,
      starTypes: config.starTypes,
      stars,
      starsById: new Map(stars.map((s) => [s.id, s])),
      allDesigns,
      allDesignsById: new Map(allDesigns.map((d) => [d.id, d])),
    };

    await AiAttackCampaignsRepo.upsert({
      playerId: 2,
      opponentId: 1,
      targetPlanets: [{ planetId: 10, starId: exploredStar.id, origin: 'initial', addedTurn: 0 }],
      status: 'active',
      capturedInitialTargets: 0,
      unwinnableTurns: 0,
      createdTurn: 0,
      updatedTurn: 0,
      abandonedTurn: 0,
      abandonReason: '',
    });

    const state = await buildAiGameState(
      aiPlayer!,
      sharedConfig,
      new Map(),
      new Map(),
      allPlanets,
      players
    );

    expect(state.exploredStarIds).toEqual([exploredStar.id]);
    expect(state.exploredStarIds).not.toContain(unexploredStar.id);
    expect(state.opponents[String(players[0].id)]).toBeDefined();
    expect(state.opponents[String(players[0].id)].troop_regeneration).toBe(
      players[0].troop_regeneration
    );
    expect(state.opponents[String(players[0].id)].techBonuses).toEqual({});
    expect(state.creditIncomePerTurn).toBe(0);
    expect(state.defaultShipDesigns?.length).toBeGreaterThan(0);
    expect(
      state.defaultShipDesigns?.some(
        (d) => d.components.includes('troop_pod') && !d.components.includes('ftl_drive')
      )
    ).toBe(true);
    expect(state.galaxyShipDesignNames).toContain('Scout');
    expect(state.techNamesByPlayer?.[String(players[0].id)]).toEqual([]);
    expect(state.tradeIncomeByOpponent).toBeDefined();
    expect(state.attackCampaigns).toHaveLength(1);
    expect(state.attackCampaigns?.[0]).toMatchObject({
      opponentId: 1,
      status: 'active',
      targetPlanets: [{ planetId: 10, starId: exploredStar.id }],
    });
  });
});
