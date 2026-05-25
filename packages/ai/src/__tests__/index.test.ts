import { describe, it, expect } from 'vitest';
import { runAITurn, getPlanetSliderActions, getResearchActions, getShipActions } from '../index.js';
import type { AiGameState, AiAction } from '../types.js';
import type { PlanetWithStats, Player, PlanetStats } from '@mooo/shared';
import { calculatePlanetStats } from '@mooo/shared';
import type { Planet } from '@mooo/shared';
import type { TechWithPrereqs } from '@mooo/shared';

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
  max_ship_range: 0.1,
  empire_focus: 'shipResources',
  can_redirect_ships: 0,
  colonizable_env: ['desert', 'steppe', 'arid', 'ocean', 'terran', 'gaia'],
  terraform_level: 0,
  research_points: 0,
  colony_multiplier: 1,
  turn: 0,
};

const DEFAULT_SPECIALS = [
  { special: 'ultra-poor', bonus_factor: 0.33, applied_to: 'industry' as const, description: '' },
  { special: 'poor', bonus_factor: 0.66, applied_to: 'industry' as const, description: '' },
  { special: 'rich', bonus_factor: 2, applied_to: 'industry' as const, description: '' },
  { special: 'ultra-rich', bonus_factor: 3, applied_to: 'industry' as const, description: '' },
  { special: 'artifacts', bonus_factor: 2, applied_to: 'research' as const, description: '' },
  { special: 'orion', bonus_factor: 4, applied_to: 'research' as const, description: '' },
  { special: 'hostile', bonus_factor: 0.5, applied_to: 'pop_growth' as const, description: '' },
  { special: 'fertile', bonus_factor: 1.5, applied_to: 'pop_growth' as const, description: '' },
  { special: 'gaia', bonus_factor: 2, applied_to: 'pop_growth' as const, description: '' },
];

function makePlanet(overrides: Partial<Planet> = {}): Planet {
  return {
    id: 1,
    star_id: 1,
    name: 'Test',
    environment: 'terran',
    size: 'medium',
    special: 'none',
    max_pop: 9.6,
    owner_id: 1,
    industry: 50,
    population: 5,
    defense: 0,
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
}

function withStats(p: Planet, pl: Player = BASE_PLAYER): PlanetWithStats {
  return { ...p, stats: calculatePlanetStats(p, pl, DEFAULT_SPECIALS) };
}

function buildMinimalState(overrides: Partial<AiGameState> = {}): AiGameState {
  const basePlanet = makePlanet();
  const basePlayer = overrides.player ?? BASE_PLAYER;
  const p = overrides.planets?.['1'] ?? withStats(basePlanet, basePlayer);
  return {
    turn: 0,
    player: basePlayer,
    opponents: {},
    stars: [{ id: 1, type: 'yellow', name: 'Sol', x: 0.5, y: 0.5 }],
    planets: { '1': p },
    exploredPlanets: {},
    ships: [],
    detectedEnemyShips: [],
    spottedEnemyShips: [],
    research: {
      points: 0,
      researchPerTurn: 0,
      allocation: { industry: 20, research: 20, defense: 20, planetology: 20, propulsion: 20, focus: 'industry', lockedCategories: '' },
      progress: { industry: 0, research: 0, defense: 0, planetology: 0, propulsion: 0 },
      currentTechs: { industry: null, research: null, defense: null, planetology: null, propulsion: null },
      researchedTechIds: [],
      visibleTechs: [],
      completedTechNames: [],
    },
    shipDesigns: [],
    shipBuildQueues: {},
    hullSizes: [],
    shipComponents: [],
    planetSpecials: DEFAULT_SPECIALS,
    starTypes: [],
    ...overrides,
  };
}

describe('runAITurn', () => {
  it('returns an array of actions', () => {
    const state = buildMinimalState();
    const actions: AiAction[] = runAITurn(state);
    expect(Array.isArray(actions)).toBe(true);
  });

  it('produces slider changes for early game planet', () => {
    const lowInd = makePlanet({
      industry: 0,
      shipResources: 0,
      defenseResources: 0,
      industryResources: 0,
      ecoResources: 0,
      researchResources: 100,
    });
    const state = buildMinimalState({
      turn: 0,
      planets: { '1': withStats(lowInd) },
    });
    const sliderActions = getPlanetSliderActions(state);
    expect(sliderActions.length).toBeGreaterThan(0);
    const a = sliderActions[0];
    expect(a.type).toBe('setPlanetSliders');
    if (a.type === 'setPlanetSliders') {
      const sum = a.shipResources + a.defenseResources + a.industryResources + a.ecoResources + a.researchResources;
      expect(sum).toBeCloseTo(100, 1);
    }
  });
});

describe('getPlanetSliderActions', () => {
  it('slider sum is always 100', () => {
    const state = buildMinimalState({ turn: 5 });
    const actions = getPlanetSliderActions(state);
    for (const a of actions) {
      if (a.type === 'setPlanetSliders') {
        const sum = a.shipResources + a.defenseResources + a.industryResources + a.ecoResources + a.researchResources;
        expect(sum).toBeCloseTo(100, 1);
      }
    }
  });

  it('prioritizes eco when pollution is high', () => {
    const pollPlanet = makePlanet({ pollution: 40, industry: 50, population: 5 });
    const state = buildMinimalState({
      planets: { '1': withStats(pollPlanet) },
    });
    const actions = getPlanetSliderActions(state);
    const sliderAction = actions.find((a) => a.type === 'setPlanetSliders');
    if (sliderAction) {
      expect(sliderAction.ecoResources).toBeGreaterThanOrEqual(15);
    }
  });

  it('skips planets not owned by AI player', () => {
    const enemyPlanet = makePlanet({ owner_id: 99 });
    const state = buildMinimalState({
      planets: { '1': withStats(enemyPlanet) },
    });
    const actions = getPlanetSliderActions(state);
    expect(actions.length).toBe(0);
  });
});

describe('getResearchActions', () => {
  it('returns allocation action', () => {
    const state = buildMinimalState();
    const actions = getResearchActions(state);
    expect(actions.length).toBeGreaterThan(0);
    const allocAction = actions.find((a) => a.type === 'setResearch' && a.allocation);
    expect(allocAction).toBeDefined();
    if (allocAction?.allocation) {
      const sum = Object.values(allocAction.allocation).reduce((s, v) => s + v, 0);
      expect(sum).toBeCloseTo(100, 0);
    }
  });

  it('selects techs with met prerequisites', () => {
    const visibleTechs: TechWithPrereqs[] = [
      { id: 1, name: 'Basic Industry', description: '', category: 'industry', level: 1, cost: 50, operation: 'multiply', target_table: 'players', target_column: 'gdp', target_value: '1.2', effect: '+20% GDP', prerequisiteIds: [] },
      { id: 2, name: 'Basic Propulsion', description: '', category: 'propulsion', level: 1, cost: 40, operation: 'set', target_table: 'players', target_column: 'max_ship_range', target_value: '0.15', effect: '+0.05 range', prerequisiteIds: [] },
    ];
    const state = buildMinimalState({
      research: {
        points: 0,
        researchPerTurn: 0,
        allocation: { industry: 20, research: 20, defense: 20, planetology: 20, propulsion: 20, focus: 'industry', lockedCategories: '' },
        progress: { industry: 0, research: 0, defense: 0, planetology: 0, propulsion: 0 },
        currentTechs: { industry: null, research: null, defense: null, planetology: null, propulsion: null },
        researchedTechIds: [],
        visibleTechs,
        completedTechNames: [],
      },
    });
    const actions = getResearchActions(state);
    const catActions = actions.filter((a) => a.type === 'setResearch' && a.category);
    expect(catActions.length).toBeGreaterThanOrEqual(1);
  });
});

describe('getShipActions', () => {
  it('returns an array', () => {
    const state = buildMinimalState({
      shipDesigns: [
        { id: 1, name: 'AI Scout', hull_size: 'tiny', components: ['ftl_drive'], owner_id: 1, is_predefined: 0 },
        { id: 2, name: 'AI Fighter', hull_size: 'small', components: ['ftl_drive', 'weapon_laser'], owner_id: 1, is_predefined: 0 },
        { id: 3, name: 'AI Transport', hull_size: 'tiny', components: ['ftl_drive', 'colony_pod'], owner_id: 1, is_predefined: 0 },
      ],
    });
    const actions = getShipActions(state);
    expect(Array.isArray(actions)).toBe(true);
  });
});
