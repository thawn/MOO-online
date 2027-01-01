import { describe, it, expect } from 'vitest';

const { buildAiGameState } = await import('../services/nextTurn/ai.js');
const { loadConfigSnapshot } = await import('../services/configSnapshot.js');
const { PlayersRepo } = await import('../db/repositories/PlayersRepo.js');
const { StarsRepo } = await import('../db/repositories/StarsRepo.js');
const { PlanetsRepo } = await import('../db/repositories/PlanetsRepo.js');
const { ShipDesignsRepo } = await import('../db/repositories/ShipDesignsRepo.js');
const { ExploredStarsRepo } = await import('../db/repositories/ExploredStarsRepo.js');
const { AiAttackCampaignsRepo } = await import('../db/repositories/AiAttackCampaignsRepo.js');
const { TreatiesRepo } = await import('../db/repositories/TreatiesRepo.js');
const { calculateResearchOutput } = await import('@mooo/shared');

describe('buildAiGameState', () => {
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

  it('exposes own tech bonuses and computes research with shared breakdown and joint factors', async () => {
    const players = await PlayersRepo.createPlayers(2);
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
    await PlanetsRepo.insertMany([
      {
        star_id: star.id,
        name: 'Partner World',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: 1,
        population: 5,
        industry: 50,
        troops: 0,
      },
      {
        star_id: star.id,
        name: 'AI World',
        environment: 'terran',
        size: 'medium',
        special: 'none',
        max_pop: 9.6,
        owner_id: 2,
        population: 5,
        industry: 50,
        troops: 0,
      },
    ]);
    const aiPlanet = (await PlanetsRepo.getByOwner(2))[0];
    await PlanetsRepo.updateColumn(aiPlanet.id, 'researchResources', 100);
    await PlanetsRepo.updateColumn(aiPlanet.id, 'industryResources', 0);
    await PlanetsRepo.updateColumn(aiPlanet.id, 'ecoResources', 0);
    await PlanetsRepo.updateColumn(aiPlanet.id, 'focus', 'researchResources');
    await TreatiesRepo.createOrReplace(1, 2, 'non_aggression', 1, 1);
    await TreatiesRepo.createOrReplace(1, 2, 'joint_research', 1, 1);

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
    const playerTechData = new Map(
      players.map((p) => [
        p.id,
        {
          techBonuses: p.id === 2 ? { research: 1.2 } : {},
          techIds: [],
          techNames: [],
        },
      ])
    );
    const aiPlayer = players.find((p) => p.id === 2)!;
    const state = await buildAiGameState(
      aiPlayer,
      sharedConfig,
      playerTechData as never,
      new Map(),
      allPlanets,
      players
    );

    expect(state.techBonuses).toEqual({ research: 1.2 });
    const ownedPlanets = Object.values(state.planets);
    const base = ownedPlanets.reduce(
      (sum, planet) =>
        sum + calculateResearchOutput(planet, aiPlayer, state.planetSpecials, state.techBonuses),
      0
    );
    expect(base).toBeGreaterThan(0);
    expect(state.research.researchPerTurn).toBeCloseTo(base * 1.75);
  });
});
