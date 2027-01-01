import { describe, it, expect } from 'vitest';
import type {
  ApiResearchState,
  GameStateResponse,
  PlanetWithStats,
  Player,
  ShipBuildQueueItem,
  SliderKey,
} from '@mooo/shared';
import {
  calculatePlanetStats,
  calculateResearchOutput,
  computeCreditGeneration,
  computeStarShipOutput,
} from '@mooo/shared';
import { buildGameViewContext } from '../gameContext.js';
import { selectFinanceView } from '../finance.js';
import { selectResearchView } from '../research.js';
import { selectStarProduction } from '../production.js';

const TECH_BONUSES = {
  gdp: 1.5,
  industry_per_capita: 1.25,
  waste: 1.1,
  waste_cost: 1.2,
  research: 1.4,
  research_per_capita: 1.3,
};

function makePlayer(overrides: Partial<Player> = {}): Player {
  return {
    id: 1,
    name: 'P1',
    color: '#fff',
    species: 'Human',
    homeworld_name: 'Earth',
    optimal_env: 'terran',
    gdp: 1,
    research: 1,
    research_per_capita: 1,
    research_chance: 0.1,
    industry_per_capita: 10,
    pop_growth: 0.07,
    waste: 1,
    additional_pop_cost: 200,
    industry_cost: 10,
    waste_cost: 0.5,
    defense_cost: 1000,
    troop_factor: 0.5,
    troop_attack: 1,
    troop_regeneration: 0.1,
    detection_range: 0.05,
    ship_detection_range: 0.01,
    ftl_speed: 0.01,
    max_ship_range: 0.1,
    empire_focus: 'balanced',
    can_redirect_ships: 0,
    can_intercept: 0,
    warp_field_disruptor: 0,
    deep_warp_bubble: 0,
    colony_multiplier: 1,
    terraform_level: 0,
    research_points: 0,
    turn: 0,
    status: 'active',
    surrender_chance: 0.2,
    xeno_friendliness: 1,
    credits_per_gdp: 0.2,
    credits: 100,
    aggression_factor: 1,
    war_threshold_pp: 1000,
    ai_difficulty: 'medium',
    colonizable_env: ['terran'],
    ...overrides,
  };
}

function makePlanet(id: number, extra: Partial<PlanetWithStats> = {}): PlanetWithStats {
  return {
    id,
    star_id: 1,
    name: `Planet ${id}`,
    environment: 'terran',
    size: 'medium',
    special: 'none',
    max_pop: 10,
    owner_id: 1,
    industry: 50,
    population: 5,
    defense: 0,
    troops: 0,
    pollution: 0,
    focus: 'industryResources',
    lockedSliders: '',
    shipResources: 20,
    defenseResources: 0,
    industryResources: 60,
    ecoResources: 10,
    researchResources: 10,
    terraform_progress: 0,
    terraform_count: 0,
    ...extra,
  } as PlanetWithStats;
}

function makeResearchState(): ApiResearchState {
  return {
    points: 0,
    researchPerTurn: 0,
    allocation: {
      industry: 20,
      research: 20,
      defense: 20,
      planetology: 20,
      propulsion: 20,
      sociology: 0,
      focus: 'industry',
      lockedCategories: '',
    },
    progress: {
      industry: 0,
      research: 0,
      defense: 0,
      planetology: 0,
      propulsion: 0,
      sociology: 0,
    },
    currentLevels: {
      industry: 0,
      research: 0,
      defense: 0,
      planetology: 0,
      propulsion: 0,
      sociology: 0,
    },
    maxLevels: {
      industry: 0,
      research: 0,
      defense: 0,
      planetology: 0,
      propulsion: 0,
      sociology: 0,
    },
    researchedTechIds: [],
    researchedTechNames: [],
    visibleTechs: [],
    categoryTechs: {
      industry: [],
      research: [],
      defense: [],
      planetology: [],
      propulsion: [],
      sociology: [],
    },
    completedTechs: [],
    jointResearchFactorsByPlanet: { '1': 0.25 },
  } as ApiResearchState;
}

function makeGame(planet: PlanetWithStats, queue: ShipBuildQueueItem[] = []): GameStateResponse {
  return {
    message: 'ok',
    gameId: 1,
    stars: [{ id: 1, name: 'Sol', type: 'yellow', x: 0, y: 0 } as never],
    planets: { owned: { [planet.id]: planet }, explored: {} },
    players: { player: { '1': makePlayer() }, opponents: {} },
    ships: { own: [], detected: [], spotted: [] },
    research: makeResearchState(),
    config: {
      species: ['Human'],
      speciesFtlSpeeds: {},
      planetSpecials: [],
      starTypes: [],
      shipDesigns: [],
      shipBuildQueues: { '1': queue },
      hullSizes: [],
      shipComponents: [],
      allShipComponents: [],
      planetEnvironments: [{ environment: 'terran', population_factor: 1 } as never],
      planetSizes: [{ size: 'medium', population: 8 } as never],
      techBonuses: TECH_BONUSES,
      fleets: [],
      galaxyScale: 100,
    },
    turn: 0,
    battles: [],
  } as GameStateResponse;
}

describe('client view model selectors', () => {
  it('uses one canonical tech-bonus and allocation projection for finance and research', () => {
    const planet = makePlanet(1);
    const game = makeGame(planet);
    const player = Object.values(game.players.player)[0] as Player;
    const sliders: Record<SliderKey, number> = {
      shipResources: 20,
      defenseResources: 0,
      industryResources: 60,
      ecoResources: 10,
      researchResources: 10,
    };
    const ctx = buildGameViewContext({
      game,
      playerId: 1,
      livePlanetSliders: { 1: sliders },
      pendingPlanetUpdates: {},
    });
    const projected = { ...planet, ...sliders };
    const expectedCredits = computeTotalCredits(projected, player);
    const expectedResearch = calculateResearchOutput(
      projected,
      player,
      game.config.planetSpecials,
      TECH_BONUSES
    );

    const finance = selectFinanceView(ctx);
    const research = selectResearchView(ctx);

    expect(finance.totalPlanetIncome).toBeCloseTo(expectedCredits);
    expect(finance.creditsIncomePerTurn).toBeCloseTo(expectedCredits);
    expect(research.base).toBeCloseTo(expectedResearch);
    expect(research.joint).toBeCloseTo(expectedResearch * 0.25);
    expect(research.total).toBeCloseTo(expectedResearch * 1.25);
    expect(ctx.effectiveOwnedPlanets[0].stats).toEqual(
      calculatePlanetStats(projected, player, game.config.planetSpecials, TECH_BONUSES)
    );
  });

  it('applies pending planet edits through the same canonical projection', () => {
    const planet = makePlanet(1);
    const game = makeGame(planet);
    const player = Object.values(game.players.player)[0] as Player;
    const ctx = buildGameViewContext({
      game,
      playerId: 1,
      livePlanetSliders: {},
      pendingPlanetUpdates: {
        '1': { shipResources: 40, industryResources: 40, ecoResources: 10, researchResources: 10 },
      },
    });

    const selected = ctx.effectiveOwnedPlanets[0];
    expect(selected.shipResources).toBe(40);
    expect(selected.stats).toEqual(
      calculatePlanetStats(selected, player, game.config.planetSpecials, TECH_BONUSES)
    );
    expect(selectFinanceView(ctx).totalPlanetIncome).toBeCloseTo(
      computeTotalCredits(selected, player)
    );
  });

  it('builds production output and ETA through shared star-output and queue helpers', () => {
    const planet = makePlanet(1);
    const queue = [
      {
        id: 1,
        design_id: 1,
        total_cost: 100,
        production_points_invested: 40,
        credits_allocated: 0,
        is_trade_goods: false,
        is_repeat: false,
      } as unknown as ShipBuildQueueItem,
    ];
    const game = makeGame(planet, queue);
    const player = Object.values(game.players.player)[0] as Player;
    const ctx = buildGameViewContext({
      game,
      playerId: 1,
      livePlanetSliders: {},
      pendingPlanetUpdates: {},
    });

    const production = selectStarProduction(ctx, 1, 0);
    const expectedOutput = computeStarShipOutput(
      [ctx.effectiveOwnedPlanets[0]],
      player,
      game.config.planetSpecials,
      TECH_BONUSES
    );

    expect(production.starShipOutput).toBeCloseTo(expectedOutput);
    expect(production.starBuildQueueETA).toEqual([2]);
    // Both List and detail views consume this same projection object.
    expect(selectStarProduction(ctx, 1, 0).ppBreakdown).toEqual(production.ppBreakdown);
  });
});

function computeTotalCredits(planet: PlanetWithStats, player: Player): number {
  return computeCreditGeneration(planet, player, [], TECH_BONUSES);
}
