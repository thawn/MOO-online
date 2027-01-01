import { describe, it, expect, vi, beforeEach } from 'vitest';
import { get } from 'svelte/store';

vi.mock('../../api/client.js', () => ({
  api: {
    getPlayerGameData: vi.fn(),
    newGalaxy: vi.fn(),
    storeUserInput: vi.fn(),
    nextTurn: vi.fn(),
  },
}));

import { battles } from '../../stores/gameState.js';
import { markBattleRead } from '../../stores/localViewState.js';
import { loadGame } from '../app/gameController.js';
import { api } from '../../api/client.js';
import type { GameStateResponse } from '@mooo/shared';

describe('markBattleRead', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function makeBattle(dbRowId: number, starName = 'Alpha') {
    return {
      dbRowId,
      star_id: 1,
      starName,
      attackerOwnerId: 1,
      defenderOwnerId: 2,
      rounds: [],
      attackerSurvivors: [],
      defenderSurvivors: [],
      attackerRetreated: false,
      defenderRetreated: false,
      winnerOwnerId: 1,
      interceptingPlayerId: null,
      isClearAttack: false,
    };
  }

  const STATS = {
    useable_industry: 50,
    max_industry: 100,
    current_gdp: 500,
    clean_eco_cost: 10,
    bonus: { gdp: 0, industry: 0, research: 0, pop_growth: 0 },
  };

  function _makePlanet(
    id: number,
    population: number
  ): GameStateResponse['planets']['owned'][string] {
    return {
      id,
      star_id: 1,
      name: `Planet ${id}`,
      environment: 'terran',
      size: 'medium',
      special: 'none',
      max_pop: 9.6,
      owner_id: 1,
      industry: 50,
      population,
      defense: 0,
      pollution: 0,
      focus: 'industryResources',
      lockedSliders: '',
      shipResources: 0,
      defenseResources: 0,
      industryResources: 100,
      ecoResources: 0,
      researchResources: 0,
      terraform_progress: 0,
      terraform_count: 0,
      stats: STATS,
    };
  }

  function makeState(
    battles: typeof makeBattle extends (...args: never[]) => infer R
      ? (R & { read?: boolean })[]
      : never
  ) {
    const ownedMap: Record<string, GameStateResponse['planets']['owned'][string]> = {};
    return {
      message: 'ok',
      player_id: 1,
      player: {
        id: 1,
        name: 'Test',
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
        can_redirect_ships: 0,
        detection_range: 3,
        empire_focus: 'balanced',
        ftl_speed: 0.01,
        ship_detection_range: 2,
        max_ship_range: 0.1,
        colonizable_env: ['terran'],
        colony_multiplier: 100,
        terraform_level: 0,
        research_points: 0,
        turn: 1,
        aggression_factor: 0.5,
        can_intercept: 1,
        credits: 1000,
        credits_per_gdp: 1,
        defense_bonus: 0,
        defense_capacity: 100,
        empire_size: 1,
        enrichment_bonus: 0,
        food_bonus: 0,
        gdp_per_capita: 1,
        growth_bonus: 0,
        industry_bonus: 0,
        industry_per_gdp: 1,
        info_level: 0,
        intercept_chance: 0,
        move_cost: 1,
        pop_growth_bonus: 0,
        pop_growth_factor: 0,
        research_bonus: 0,
        research_per_gdp: 1,
        ship_capacity: 100,
        terraform_bonus: 0,
        terraform_cost: 1,
        trade_income: 0,
        trade_expense: 0,
        transport_cost: 1,
        wars_of_reconquest: 0,
      },
      stars: [],
      planets: { owned: ownedMap, explored: {} },
      players: { player: { '1': { id: 1 } }, opponents: {} },
      ships: { own: [], detected: [], spotted: [] },
      research: {
        points: 0,
        researchPerTurn: 0,
        allocation: {
          industry: 20,
          research: 20,
          defense: 20,
          planetology: 20,
          propulsion: 20,
          focus: 'industry',
          lockedCategories: '',
        },
        progress: { industry: 0, research: 0, defense: 0, planetology: 0, propulsion: 0 },
        currentTechs: {
          industry: null,
          research: null,
          defense: null,
          planetology: null,
          propulsion: null,
        },
        researchedTechIds: [],
        visibleTechs: [],
        completedTechs: [],
      },
      config: {
        species: ['Human'],
        speciesFtlSpeeds: {},
        planetSpecials: [],
        starTypes: [],
        shipDesigns: [],
        shipBuildQueues: {},
        hullSizes: [],
        shipComponents: [],
        allShipComponents: [],
        planetEnvironments: [],
        planetSizes: [],
        techBonuses: {},
        fleets: [],
        galaxyScale: 100,
      },
      turn: 1,
      battles: battles as any,
    };
  }

  it('marks a battle as read by dbRowId', async () => {
    const battle1 = makeBattle(1);
    const battle2 = makeBattle(2);

    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(makeState([battle1, battle2]));

    await loadGame(1);
    expect(get(battles)).toHaveLength(2);
    expect(get(battles)[0].read).toBe(undefined);
    expect(get(battles)[1].read).toBe(undefined);

    markBattleRead(2);

    expect(get(battles)[0].read).toBe(undefined);
    expect(get(battles)[1].read).toBe(true);
  });

  it('does not mark battle as read if dbRowId does not match', async () => {
    const battle1 = makeBattle(1);

    vi.mocked(api.getPlayerGameData).mockResolvedValueOnce(makeState([battle1]));

    await loadGame(1);

    markBattleRead(999);

    expect(get(battles)[0].read).toBeFalsy();
  });
});
