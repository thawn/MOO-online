import { describe, it, expect } from 'vitest';
import { makePlayer, DEFAULT_PLANET_SPECIALS, makePlanetWithStats } from './fixtures.js';
import { optimizePlanetSliders, getPlanetSliderActions } from '../planetStrategy.js';
import type { AiGameState } from '../types.js';
import type { PlanetWithStats } from '@mooo/shared';

const BASE_PLAYER = makePlayer();

const DEFAULT_SPECIALS = DEFAULT_PLANET_SPECIALS;

function makePlanet(overrides: Partial<PlanetWithStats> = {}): PlanetWithStats {
  return makePlanetWithStats(overrides, BASE_PLAYER, DEFAULT_SPECIALS);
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
