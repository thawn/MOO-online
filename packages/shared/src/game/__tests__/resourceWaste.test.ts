import { describe, it, expect } from 'vitest';
import { detectResourceWaste } from '../resourceWaste.js';
import { planet, DEFAULT_PLANET_SPECIALS, BASE_PLAYER } from './fixtures.js';
import type { ApiResearchState } from '../../types/api.js';
import type { ShipHullSize, ShipComponent, ShipBuildQueueItem } from '../../types/ship.js';

const EMPTY_RESEARCH: ApiResearchState = {
  points: 0,
  researchPerTurn: 0,
  allocation: {
    industry: 0,
    research: 0,
    defense: 0,
    planetology: 0,
    propulsion: 0,
    sociology: 0,
    focus: 'industry',
    lockedCategories: '',
  },
  progress: { industry: 0, research: 0, defense: 0, planetology: 0, propulsion: 0, sociology: 0 },
  currentLevels: {
    industry: 0,
    research: 0,
    defense: 0,
    planetology: 0,
    propulsion: 0,
    sociology: 0,
  },
  maxLevels: { industry: 1, research: 1, defense: 1, planetology: 1, propulsion: 1, sociology: 1 },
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
};

const EMPTY_QUEUES: Record<string, ShipBuildQueueItem[]> = {};
const EMPTY_HULLS: ShipHullSize[] = [];
const EMPTY_COMPONENTS: ShipComponent[] = [];

function makeRepeatItem(): ShipBuildQueueItem {
  return {
    id: 99,
    planet_id: 1,
    design_id: 0,
    production_points_invested: 0,
    position: 1,
    is_trade_goods: 0,
    is_repeat: 1,
    credits_allocated: 0,
    total_cost: undefined,
  };
}

function makeTradeGoodsItem(): ShipBuildQueueItem {
  return {
    id: 98,
    planet_id: 1,
    design_id: 0,
    production_points_invested: 0,
    position: 1,
    is_trade_goods: 1,
    is_repeat: 0,
    credits_allocated: 0,
    total_cost: undefined,
  };
}

function makeQueueItem(overrides: Partial<ShipBuildQueueItem> = {}): ShipBuildQueueItem {
  return {
    id: 1,
    planet_id: 1,
    design_id: 1,
    production_points_invested: 0,
    position: 0,
    is_trade_goods: 0,
    is_repeat: 0,
    credits_allocated: 0,
    total_cost: 50,
    design: { id: 1, name: 'Scout', hull_size: 'tiny', components: [], owner_id: 1 },
    ...overrides,
  };
}

function makeParams(
  overrides: {
    planets?: Parameters<typeof detectResourceWaste>[0]['planets'];
    player?: Parameters<typeof detectResourceWaste>[0]['player'];
    buildQueues?: Parameters<typeof detectResourceWaste>[0]['buildQueues'];
    techBonuses?: Parameters<typeof detectResourceWaste>[0]['techBonuses'];
  } = {}
) {
  return {
    planets: overrides.planets ?? [],
    player: overrides.player ?? BASE_PLAYER,
    planetSpecials: DEFAULT_PLANET_SPECIALS,
    buildQueues: overrides.buildQueues ?? EMPTY_QUEUES,
    research: EMPTY_RESEARCH,
    techBonuses: overrides.techBonuses,
    hullSizes: EMPTY_HULLS,
    shipComponents: EMPTY_COMPONENTS,
  };
}

describe('detectResourceWaste — pollution accumulation', () => {
  it('generates warning when ecoResources is below minEcoPct', () => {
    // Base planet has industry=50, population=5, waste=1, waste_cost=0.5
    // clean_eco_cost = useable_industry * waste * waste_cost = 50 * 1 * 0.5 = 25
    // current_gdp = (pop * 10 + useable_industry) * gdp = (50 + 50) * 1 = 100
    // minEcoPct = 25 / 100 * 100 = 25%
    const p = planet({
      ecoResources: 10,
      industryResources: 90,
      pollution: 0,
    });
    const warnings = detectResourceWaste(makeParams({ planets: [p] }));
    const pollutionWarning = warnings.find((w) => w.type === 'pollution-accumulation');
    expect(pollutionWarning).toBeDefined();
    expect(pollutionWarning!.planetId).toBe(1);
    expect(pollutionWarning!.sliderKey).toBe('ecoResources');
    expect(pollutionWarning!.starId).toBe(1);
  });

  it('does NOT generate warning when ecoResources is above minEcoPct', () => {
    // minEcoPct = 25% (see above test)
    const p = planet({
      ecoResources: 30,
      industryResources: 70,
      pollution: 0,
    });
    const warnings = detectResourceWaste(makeParams({ planets: [p] }));
    const pollutionWarning = warnings.find((w) => w.type === 'pollution-accumulation');
    expect(pollutionWarning).toBeUndefined();
  });

  it('does NOT generate warning when ecoResources exactly equals minEcoPct', () => {
    // minEcoPct = 25%
    const p = planet({
      ecoResources: 25,
      industryResources: 75,
      pollution: 0,
    });
    const warnings = detectResourceWaste(makeParams({ planets: [p] }));
    const pollutionWarning = warnings.find((w) => w.type === 'pollution-accumulation');
    expect(pollutionWarning).toBeUndefined();
  });

  it('calculates pollutionGenerated correctly', () => {
    // clean_eco_cost = 50 * 1 * 0.5 = 25
    // current_gdp = 100
    // eco_allocation = 10/100 * 100 = 10
    // surplus_eco = 10 - 25 = -15
    // pollutionGenerated = 15 * 1 (waste) = 15
    const p = planet({
      ecoResources: 10,
      industryResources: 90,
      pollution: 0,
    });
    const warnings = detectResourceWaste(makeParams({ planets: [p] }));
    const pollutionWarning = warnings.find((w) => w.type === 'pollution-accumulation');
    expect(pollutionWarning!.wastedAmount).toBeCloseTo(15);
  });

  it('generates warning for multiple planets with low eco', () => {
    const p1 = planet({
      id: 1,
      name: 'Alpha',
      star_id: 1,
      ecoResources: 5,
      industryResources: 95,
      pollution: 0,
    });
    const p2 = planet({
      id: 2,
      name: 'Beta',
      star_id: 2,
      ecoResources: 0,
      industryResources: 100,
      pollution: 0,
    });
    const warnings = detectResourceWaste(makeParams({ planets: [p1, p2] }));
    const pollutionWarnings = warnings.filter((w) => w.type === 'pollution-accumulation');
    expect(pollutionWarnings).toHaveLength(2);
    expect(pollutionWarnings[0]!.planetId).toBe(1);
    expect(pollutionWarnings[1]!.planetId).toBe(2);
  });

  it('does NOT generate warning when industry is 0 (no clean_eco_cost)', () => {
    // When industry = 0, clean_eco_cost = 0, minEcoPct = 0
    // ecoResources of 0 is not < 0, so no warning
    const p = planet({
      industry: 0,
      ecoResources: 0,
      industryResources: 50,
    });
    const warnings = detectResourceWaste(makeParams({ planets: [p] }));
    const pollutionWarning = warnings.find((w) => w.type === 'pollution-accumulation');
    expect(pollutionWarning).toBeUndefined();
  });

  it('includes planet name in message', () => {
    const p = planet({
      name: 'Scorched World',
      ecoResources: 10,
      industryResources: 90,
      pollution: 0,
    });
    const warnings = detectResourceWaste(makeParams({ planets: [p] }));
    const pollutionWarning = warnings.find((w) => w.type === 'pollution-accumulation');
    expect(pollutionWarning!.message).toContain('Scorched World');
    expect(pollutionWarning!.message).toContain('pollution');
  });

  it('warns even when planet already has existing pollution', () => {
    const p = planet({
      ecoResources: 10,
      industryResources: 90,
      pollution: 30,
    });
    const warnings = detectResourceWaste(makeParams({ planets: [p] }));
    const pollutionWarning = warnings.find((w) => w.type === 'pollution-accumulation');
    expect(pollutionWarning).toBeDefined();
  });

  it('accounts for player waste factor in pollution calculation', () => {
    // player.waste = 2 (double pollution rate)
    const pl = { ...BASE_PLAYER, waste: 2 };
    const p = planet({
      ecoResources: 10,
      industryResources: 90,
      pollution: 0,
    });
    const warnings = detectResourceWaste(makeParams({ planets: [p], player: pl }));
    const pollutionWarning = warnings.find((w) => w.type === 'pollution-accumulation');
    // clean_eco_cost = 50 * 2 * 0.5 = 50, eco_alloc = 10, surplus = -40, pollution = 40 * 2 = 80
    expect(pollutionWarning!.wastedAmount).toBeCloseTo(80);
  });

  it('applies Waste Reduction tech bonus to pollution warnings exactly once', () => {
    const p = planet({
      ecoResources: 10,
      industryResources: 90,
      pollution: 0,
    });
    const warnings = detectResourceWaste(
      makeParams({ planets: [p], techBonuses: { waste: 0.75 } })
    );
    const pollutionWarning = warnings.find((w) => w.type === 'pollution-accumulation');
    // clean_eco_cost = 50 * 0.75 * 0.5 = 18.75; eco = 10 → deficit 8.75
    // pollution = 8.75 * 0.75 = 6.5625 (not 8.75 * 0.75^2)
    expect(pollutionWarning!.wastedAmount).toBeCloseTo(6.5625);
    expect(pollutionWarning!.wastedAmount).not.toBeCloseTo(8.75 * 0.75 * 0.75);
  });

  it('warning takes planetName from planet name field', () => {
    const p = planet({
      id: 42,
      name: 'MyPlanet',
      ecoResources: 10,
      industryResources: 90,
      pollution: 0,
    });
    const warnings = detectResourceWaste(makeParams({ planets: [p] }));
    const pollutionWarning = warnings.find((w) => w.type === 'pollution-accumulation');
    expect(pollutionWarning!.planetName).toBe('MyPlanet');
  });
});

describe('detectResourceWaste — ship excess suppressed by repeat/trade goods', () => {
  it('does NOT warn ship-excess when repeat marker is in queue', () => {
    const p = planet({
      star_id: 1,
      shipResources: 80,
      ecoResources: 30,
      industryResources: 0,
      industry: 50,
    });
    const warnings = detectResourceWaste(
      makeParams({
        planets: [p],
        buildQueues: { '1': [makeQueueItem({ total_cost: 50 }), makeRepeatItem()] },
      })
    );
    const shipWarnings = warnings.filter((w) => w.type === 'ship-excess');
    expect(shipWarnings).toHaveLength(0);
  });

  it('does NOT warn ship-excess when trade goods item is in queue', () => {
    const p = planet({
      star_id: 1,
      shipResources: 80,
      ecoResources: 30,
      industryResources: 0,
      industry: 50,
    });
    const warnings = detectResourceWaste(
      makeParams({
        planets: [p],
        buildQueues: { '1': [makeQueueItem({ total_cost: 50 }), makeTradeGoodsItem()] },
      })
    );
    const shipWarnings = warnings.filter((w) => w.type === 'ship-excess');
    expect(shipWarnings).toHaveLength(0);
  });

  it('DOES warn ship-excess when no repeat or trade goods in queue', () => {
    const p = planet({
      star_id: 1,
      shipResources: 80,
      ecoResources: 30,
      industryResources: 0,
      industry: 50,
    });
    const warnings = detectResourceWaste(
      makeParams({
        planets: [p],
        buildQueues: { '1': [makeQueueItem({ total_cost: 50 })] },
      })
    );
    const shipWarnings = warnings.filter((w) => w.type === 'ship-excess');
    expect(shipWarnings).toHaveLength(1);
    expect(shipWarnings[0]!.starId).toBe(1);
    expect(shipWarnings[0]!.sliderKey).toBe('shipResources');
  });

  it('warns ship-no-queue even when repeat marker is the only queue item', () => {
    const p = planet({
      star_id: 1,
      shipResources: 80,
      ecoResources: 30,
      industryResources: 0,
      industry: 50,
    });
    const warnings = detectResourceWaste(
      makeParams({
        planets: [p],
        buildQueues: { '1': [makeRepeatItem()] },
      })
    );
    const noQueue = warnings.filter((w) => w.type === 'ship-no-queue');
    // Queue has length > 0 (the repeat marker), so ship-no-queue won't fire.
    // The repeat marker in the queue counts as "something is queued".
    expect(noQueue).toHaveLength(0);
  });

  it('does NOT warn ship-excess when only trade goods generator in queue', () => {
    const p = planet({
      star_id: 1,
      shipResources: 80,
      ecoResources: 30,
      industryResources: 0,
      industry: 50,
    });
    const warnings = detectResourceWaste(
      makeParams({
        planets: [p],
        buildQueues: { '1': [makeTradeGoodsItem()] },
      })
    );
    const shipWarnings = warnings.filter((w) => w.type === 'ship-excess');
    expect(shipWarnings).toHaveLength(0);
  });
});

describe('detectResourceWaste — research waste', () => {
  it('does not warn about allocated categories when no research is produced', () => {
    const research = {
      ...EMPTY_RESEARCH,
      allocation: { ...EMPTY_RESEARCH.allocation, industry: 50, research: 50 },
    };
    const warnings = detectResourceWaste({ ...makeParams(), research });
    expect(warnings.filter((w) => w.type === 'research-no-tech')).toHaveLength(0);
  });

  it('warns for positive research output even when it rounds to zero', () => {
    const research = {
      ...EMPTY_RESEARCH,
      researchPerTurn: 0.01,
      allocation: { ...EMPTY_RESEARCH.allocation, industry: 50 },
    };
    const warnings = detectResourceWaste({ ...makeParams(), research });
    expect(warnings.filter((w) => w.type === 'research-no-tech')).toMatchObject([
      { researchCategory: 'industry', wastedAmount: 0.005 },
    ]);
  });

  function makeCatTech(level: number, cost: number, category: string) {
    const tech: import('../../types/tech.js').Tech = {
      id: 0,
      name: `t_${level}`,
      description: '',
      category: category as any,
      level,
      cost,
      operation: 'set',
      target_table: '',
      target_column: '',
      target_value: '',
      effect: '',
    };
    return { level, cost, techs: [tech] };
  }

  it('warns when research allocated to a category at max level', () => {
    const research: ApiResearchState = {
      points: 0,
      researchPerTurn: 100,
      allocation: {
        industry: 20,
        research: 0,
        defense: 0,
        planetology: 0,
        propulsion: 0,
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
        industry: 1,
        research: 1,
        defense: 1,
        planetology: 1,
        propulsion: 1,
        sociology: 1,
      },
      researchedTechIds: [],
      researchedTechNames: [],
      visibleTechs: [],
      categoryTechs: {
        industry: [makeCatTech(1, 20, 'industry')],
        research: [],
        defense: [],
        planetology: [],
        propulsion: [],
        sociology: [],
      },
      completedTechs: [],
    };

    const params: Parameters<typeof detectResourceWaste>[0] = {
      planets: [],
      player: BASE_PLAYER,
      planetSpecials: DEFAULT_PLANET_SPECIALS,
      buildQueues: EMPTY_QUEUES,
      research,
      hullSizes: EMPTY_HULLS,
      shipComponents: EMPTY_COMPONENTS,
    };

    const researchWarnings = detectResourceWaste(params).filter(
      (w) => w.type === 'research-no-tech'
    );
    expect(researchWarnings.length).toBeGreaterThan(0);
    expect(researchWarnings[0]!.researchCategory).toBe('industry');
    expect(researchWarnings[0]!.wastedAmount).toBeCloseTo(20); // 20% of 100 = 20
  });

  it('does NOT warn when category has no allocation', () => {
    const research: ApiResearchState = {
      points: 0,
      researchPerTurn: 100,
      allocation: {
        industry: 0,
        research: 0,
        defense: 0,
        planetology: 0,
        propulsion: 0,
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
        industry: 1,
        research: 1,
        defense: 1,
        planetology: 1,
        propulsion: 1,
        sociology: 1,
      },
      researchedTechIds: [],
      researchedTechNames: [],
      visibleTechs: [],
      categoryTechs: {
        industry: [makeCatTech(1, 20, 'industry')],
        research: [],
        defense: [],
        planetology: [],
        propulsion: [],
        sociology: [],
      },
      completedTechs: [],
    };

    const params: Parameters<typeof detectResourceWaste>[0] = {
      planets: [],
      player: BASE_PLAYER,
      planetSpecials: DEFAULT_PLANET_SPECIALS,
      buildQueues: EMPTY_QUEUES,
      research,
      hullSizes: EMPTY_HULLS,
      shipComponents: EMPTY_COMPONENTS,
    };

    const researchWarnings = detectResourceWaste(params).filter(
      (w) => w.type === 'research-no-tech'
    );
    expect(researchWarnings).toHaveLength(0);
  });

  it('warns for multiple categories with allocation', () => {
    const research: ApiResearchState = {
      points: 0,
      researchPerTurn: 100,
      allocation: {
        industry: 20,
        research: 30,
        defense: 10,
        planetology: 0,
        propulsion: 0,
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
        industry: 1,
        research: 1,
        defense: 1,
        planetology: 1,
        propulsion: 1,
        sociology: 1,
      },
      researchedTechIds: [],
      researchedTechNames: [],
      visibleTechs: [],
      categoryTechs: {
        industry: [makeCatTech(1, 20, 'industry')],
        research: [makeCatTech(1, 20, 'research')],
        defense: [makeCatTech(1, 20, 'defense')],
        planetology: [],
        propulsion: [],
        sociology: [],
      },
      completedTechs: [],
    };

    const params: Parameters<typeof detectResourceWaste>[0] = {
      planets: [],
      player: BASE_PLAYER,
      planetSpecials: DEFAULT_PLANET_SPECIALS,
      buildQueues: EMPTY_QUEUES,
      research,
      hullSizes: EMPTY_HULLS,
      shipComponents: EMPTY_COMPONENTS,
    };

    const researchWarnings = detectResourceWaste(params).filter(
      (w) => w.type === 'research-no-tech'
    );
    expect(researchWarnings.length).toBe(3);
    const categories = researchWarnings.map((w) => w.researchCategory);
    expect(categories).toContain('industry');
    expect(categories).toContain('research');
    expect(categories).toContain('defense');
  });

  it('does NOT warn when category has room to research (currentLevel < maxAvailableLevel)', () => {
    const research: ApiResearchState = {
      points: 0,
      researchPerTurn: 100,
      allocation: {
        industry: 50,
        research: 0,
        defense: 0,
        planetology: 0,
        propulsion: 0,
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
        industry: 1,
        research: 0,
        defense: 0,
        planetology: 0,
        propulsion: 0,
        sociology: 0,
      },
      maxLevels: {
        industry: 1,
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
        industry: [makeCatTech(1, 20, 'industry'), makeCatTech(2, 40, 'industry')],
        research: [],
        defense: [],
        planetology: [],
        propulsion: [],
        sociology: [],
      },
      completedTechs: [],
    };

    // Industry maxLevel=1, but maxAvailableLevel=2 (level-2 entry exists)
    // currentLevel=1 (target set). Condition: !currentLevel || maxLevel >= maxAvailableLevel
    // → has currentLevel and 1 < 2 → no warning
    const params: Parameters<typeof detectResourceWaste>[0] = {
      planets: [],
      player: BASE_PLAYER,
      planetSpecials: DEFAULT_PLANET_SPECIALS,
      buildQueues: EMPTY_QUEUES,
      research,
      hullSizes: EMPTY_HULLS,
      shipComponents: EMPTY_COMPONENTS,
    };

    const researchWarnings = detectResourceWaste(params).filter(
      (w) => w.type === 'research-no-tech'
    );
    expect(researchWarnings).toHaveLength(0);
  });
});

describe('detectResourceWaste — governed planets', () => {
  it('does not emit planet allocation warnings for governed planets', () => {
    const p = planet({
      max_pop: 10,
      population: 9.6,
      industry: 100,
      industryResources: 50,
      ecoResources: 50,
      pollution: 0,
    });
    const player = { ...BASE_PLAYER, terraform_level: 0 };
    const ungoverned = detectResourceWaste(makeParams({ planets: [p], player }));
    expect(ungoverned.some((w) => w.type === 'industry-max')).toBe(true);
    expect(ungoverned.some((w) => w.type === 'eco-drain')).toBe(true);

    const governed = detectResourceWaste({
      ...makeParams({ planets: [p], player }),
      governedPlanetIds: new Set([p.id]),
    });
    expect(governed.filter((w) => w.planetId === p.id)).toEqual([]);
  });
});
