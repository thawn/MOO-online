import { describe, it, expect } from 'vitest';
import { optimizePlanetSliders, getPlanetSliderActions } from '../planetStrategy.js';
import type { AiGameState } from '../types.js';
import type { PlanetWithStats, Player } from '@mooo/shared';
import { calculatePlanetStats } from '@mooo/shared';

const BASE_PLAYER: Player = {
  id: 1,
  name: 'AI Player',
  color: '#abcdef',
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
  detection_range: 0.05,
  ship_detection_range: 0.01,
  ftl_speed: 0.01,
  max_ship_range: 0.5,
  empire_focus: 'shipResources',
  can_redirect_ships: 0,
  can_intercept: 0,
  warp_field_disruptor: 0,
  deep_warp_bubble: 0,
  colonizable_env: ['desert', 'steppe', 'arid', 'ocean', 'terran', 'gaia'],
  terraform_level: 0,
  research_points: 0,
  colony_multiplier: 1,
  surrender_chance: 0,
  xeno_friendliness: 0,
  turn: 10,
  status: 'active',
  troop_attack: 1.0,
  troop_factor: 0.5,
  troop_regeneration: 0.1,
  credits: 0,
  credits_per_gdp: 0.5,
  trade_revenue_base: 0.5,
  aggression_factor: 1.0,
  war_threshold_pp: 1000,
  ai_difficulty: 'medium',
};

const DEFAULT_SPECIALS = [
  { special: 'ultra-poor', bonus_factor: 0.33, applied_to: 'gdp' as const, description: '' },
  { special: 'poor', bonus_factor: 0.66, applied_to: 'gdp' as const, description: '' },
  { special: 'rich', bonus_factor: 2, applied_to: 'gdp' as const, description: '' },
  { special: 'ultra-rich', bonus_factor: 3, applied_to: 'gdp' as const, description: '' },
  { special: 'inspiring', bonus_factor: 2, applied_to: 'research' as const, description: '' },
  { special: 'orion', bonus_factor: 4, applied_to: 'research' as const, description: '' },
  { special: 'hostile', bonus_factor: 0.5, applied_to: 'pop_growth' as const, description: '' },
  { special: 'fertile', bonus_factor: 1.5, applied_to: 'pop_growth' as const, description: '' },
  { special: 'gaia', bonus_factor: 2, applied_to: 'pop_growth' as const, description: '' },
];

function makePlanet(
  overrides: Partial<{
    id: number;
    star_id: number;
    name: string;
    environment: string;
    size: string;
    special: string;
    max_pop: number;
    owner_id: number | null;
    population: number;
    industry: number;
    defense: number;
    troops: number;
    pollution: number;
    focus: string;
    lockedSliders: string;
    shipResources: number;
    defenseResources: number;
    industryResources: number;
    ecoResources: number;
    researchResources: number;
    terraform_progress: number;
    terraform_count: number;
  }> = {}
): PlanetWithStats {
  const p = {
    id: 1,
    star_id: 1,
    name: 'Test',
    environment: 'terran',
    size: 'medium',
    special: 'none',
    max_pop: 9.6,
    owner_id: 1,
    population: 5,
    industry: 50,
    defense: 0,
    troops: 0,
    pollution: 0,
    focus: 'industryResources',
    lockedSliders: '',
    shipResources: 0,
    defenseResources: 0,
    industryResources: 50,
    ecoResources: 50,
    researchResources: 0,
    terraform_progress: 0,
    terraform_count: 0,
    ...overrides,
  };
  const stats = calculatePlanetStats(p, BASE_PLAYER, DEFAULT_SPECIALS);
  return { ...p, stats };
}

function buildState(overrides: Partial<AiGameState> = {}): AiGameState {
  return {
    turn: 10,
    player: BASE_PLAYER,
    opponents: {},
    stars: [
      {
        id: 1,
        type: 'yellow',
        name: 'Sol',
        x: 0.5,
        y: 0.5,
        system_focus: null,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
      {
        id: 2,
        type: 'blue',
        name: 'Beta',
        x: 0.55,
        y: 0.55,
        system_focus: null,
        deployment_target_star_id: null,
        defend_only_owners: '',
      },
    ],
    planets: { '1': makePlanet() },
    exploredPlanets: {},
    exploredStarIds: [1, 2],
    ships: [],
    detectedEnemyShips: [],
    spottedEnemyShips: [],
    research: {
      points: 0,
      researchPerTurn: 0,
      allocation: {
        industry: 20,
        research: 20,
        defense: 20,
        planetology: 20,
        propulsion: 20,
        sociology: 20,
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
    },
    shipDesigns: [],
    shipBuildQueues: {},
    hullSizes: [],
    shipComponents: [],
    planetSpecials: DEFAULT_SPECIALS,
    starTypes: [],
    warState: 'peace',
    battleResults: [],
    lastTurnPlanetsLost: 0,
    diplomaticStates: [],
    ...overrides,
  };
}

describe('optimizePlanetSliders — inspiring planets', () => {
  it('inspiring planet skips industry boost', () => {
    const planet = makePlanet({
      special: 'inspiring',
      population: 3,
      industry: 20,
    });
    const state = buildState({
      planets: { '1': planet },
    });

    const sliders = optimizePlanetSliders(planet, state.player, state);

    // Industry should stay low (not boosted to 60)
    expect(sliders.industryResources).toBeLessThan(20);
    expect(sliders.focus).toBe('researchResources');
  });

  it('inspiring planet prioritizes research', () => {
    const planet = makePlanet({
      special: 'inspiring',
      population: 3,
      industry: 20,
    });
    const state = buildState({
      planets: { '1': planet },
    });

    const sliders = optimizePlanetSliders(planet, state.player, state);

    // Research should be high (at least 35%)
    expect(sliders.researchResources).toBeGreaterThanOrEqual(35);
    expect(sliders.focus).toBe('researchResources');
  });

  it('inspiring planet prioritizes eco when below max pop', () => {
    const planet = makePlanet({
      special: 'inspiring',
      population: 3,
      max_pop: 12,
      industry: 20,
    });
    const state = buildState({
      planets: { '1': planet },
    });

    const sliders = optimizePlanetSliders(planet, state.player, state);

    // Eco should be relatively high to support population growth (at least 20%)
    expect(sliders.ecoResources).toBeGreaterThanOrEqual(20);
  });

  it('inspiring planet continues research focus near max pop', () => {
    const planet = makePlanet({
      special: 'inspiring',
      population: 9,
      max_pop: 10,
      industry: 20,
    });
    const state = buildState({
      planets: { '1': planet },
    });

    const sliders = optimizePlanetSliders(planet, state.player, state);

    // Research should still be prioritized
    expect(sliders.researchResources).toBeGreaterThanOrEqual(30);
    expect(sliders.ecoResources).toBeGreaterThanOrEqual(20);
  });

  it('inspiring planet works with multiple specials', () => {
    const planet = makePlanet({
      special: 'rich,inspiring',
      population: 3,
      industry: 20,
    });
    const state = buildState({
      planets: { '1': planet },
    });

    const sliders = optimizePlanetSliders(planet, state.player, state);

    // Still an inspiring planet - should skip industry and focus on research
    expect(sliders.industryResources).toBeLessThan(20);
    expect(sliders.focus).toBe('researchResources');
  });

  it('regular planet still follows industry→ships pattern', () => {
    const planet = makePlanet({
      special: 'none',
      population: 5,
      industry: 20,
    });
    const state = buildState({
      planets: { '1': planet },
    });

    const sliders = optimizePlanetSliders(planet, state.player, state);

    // Regular planet should have boosted industry
    expect(sliders.industryResources).toBeGreaterThanOrEqual(40);
  });
});

describe('getPlanetSliderActions — inspiring planets', () => {
  it('generates correct actions for inspiring planet', () => {
    const inspiringPlanet = makePlanet({
      id: 1,
      special: 'inspiring',
      population: 3,
      industry: 20,
      ecoResources: 20,
      researchResources: 30,
    });

    const regularPlanet = makePlanet({
      id: 2,
      special: 'none',
      population: 5,
      industry: 20,
      ecoResources: 20,
      researchResources: 30,
    });

    const state = buildState({
      planets: {
        '1': inspiringPlanet,
        '2': regularPlanet,
      },
    });

    const actions = getPlanetSliderActions(state);

    expect(actions.length).toBeGreaterThan(0);

    const inspiringAction = actions.find((a) => a.planetId === 1);
    expect(inspiringAction).toBeDefined();
    if (inspiringAction) {
      expect(inspiringAction.focus).toBe('researchResources');
      expect(inspiringAction.industryResources).toBeLessThan(20);
      expect(inspiringAction.researchResources).toBeGreaterThanOrEqual(35);
    }
  });

  it('handles mixed fleet of inspiring and regular planets', () => {
    const inspiringPlanet = makePlanet({
      id: 1,
      special: 'inspiring',
      population: 3,
      industry: 20,
    });

    const regularPlanet = makePlanet({
      id: 2,
      special: 'none',
      population: 5,
      industry: 20,
    });

    const state = buildState({
      planets: {
        '1': inspiringPlanet,
        '2': regularPlanet,
      },
    });

    const actions = getPlanetSliderActions(state);

    const inspiringAction = actions.find((a) => a.planetId === 1);
    const regularAction = actions.find((a) => a.planetId === 2);

    expect(inspiringAction).toBeDefined();
    expect(regularAction).toBeDefined();

    // Inspiring planet should have research focus
    if (inspiringAction) {
      expect(inspiringAction.focus).toBe('researchResources');
    }

    // Regular planet should have industry focus
    if (regularAction) {
      expect(regularAction.focus).toBe('industryResources');
    }
  });
});
