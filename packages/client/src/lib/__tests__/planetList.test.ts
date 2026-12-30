import { describe, it, expect } from 'vitest';
import { filterAndSortPlanets } from '../planetList.js';
import type { PlanetWithStats, Player, PlanetSpecialBonus } from '@mooo/shared';
import type { PlanetSortKey, OwnershipFilter, PlanetListOptions } from '../planetList.js';

// ── Helpers ──────────────────────────────────────────────────────────────────

function basePlayer(overrides: Partial<Player> = {}): Player {
  return {
    id: 1,
    name: 'Player 1',
    color: '#d8e8f8',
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
    troop_attack: 1.0,
    troop_regeneration: 0.1,
    detection_range: 0.05,
    ship_detection_range: 0.01,
    ftl_speed: 0.01,
    max_ship_range: 0.1,
    empire_focus: 'shipResources',
    can_redirect_ships: 0,
    can_intercept: 0,
    warp_field_disruptor: 0,
    deep_warp_bubble: 0,
    colonizable_env: ['terran', 'desert', 'ocean'],
    terraform_level: 0,
    research_points: 0,
    colony_multiplier: 1,
    turn: 0,
    status: 'active',
    surrender_chance: 0.2,
    xeno_friendliness: 1.0,
    credits_per_gdp: 0.2,
    credits: 0,
    aggression_factor: 1.0,
    war_threshold_pp: 1000,
    ai_difficulty: 'medium',
    ...overrides,
  };
}

function planet(overrides: Partial<PlanetWithStats> = {}, idx = 0): PlanetWithStats {
  const id = idx + 1;
  return {
    id,
    star_id: id,
    name: `Planet ${String.fromCharCode(65 + idx)}`,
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
    shipResources: 0,
    defenseResources: 0,
    industryResources: 100,
    ecoResources: 0,
    researchResources: 0,
    terraform_progress: 0,
    terraform_count: 0,
    stats: {
      useable_industry: 0,
      max_industry: 100,
      current_gdp: 100,
      clean_eco_cost: 5,
      bonus: {
        gdp: 1,
        research: 0.1,
        pop_growth: 0,
      },
    },
    ...overrides,
  };
}

const defaultPlanetSpecials: PlanetSpecialBonus[] = [
  { special: 'ultra-poor', bonus_factor: 0.33, applied_to: 'gdp', description: '' },
  { special: 'poor', bonus_factor: 0.66, applied_to: 'gdp', description: '' },
  { special: 'rich', bonus_factor: 2, applied_to: 'gdp', description: '' },
  { special: 'ultra-rich', bonus_factor: 3, applied_to: 'gdp', description: '' },
  { special: 'inspiring', bonus_factor: 2, applied_to: 'research', description: '' },
  { special: 'orion', bonus_factor: 4, applied_to: 'research', description: '' },
  { special: 'hostile', bonus_factor: 0.5, applied_to: 'pop_growth', description: '' },
  { special: 'fertile', bonus_factor: 1.5, applied_to: 'pop_growth', description: '' },
  { special: 'gaia', bonus_factor: 2, applied_to: 'pop_growth', description: '' },
];

const defaultOptions: PlanetListOptions = {
  currentPlayerId: 1,
  currentPlayerData: basePlayer(),
  planetSpecials: defaultPlanetSpecials,
  techBonuses: {},
};

function defaultFilters() {
  return {
    searchQuery: '',
    ownershipFilter: 'all' as OwnershipFilter,
    envFilter: 'all',
    sizeFilter: 'all',
    focusFilter: 'all',
  };
}

function sort(
  planets: PlanetWithStats[],
  sortKey: PlanetSortKey,
  sortAsc = true,
  options = defaultOptions
): PlanetWithStats[] {
  const f = defaultFilters();
  return filterAndSortPlanets(
    planets,
    options,
    f.searchQuery,
    f.ownershipFilter,
    f.envFilter,
    f.sizeFilter,
    f.focusFilter,
    sortKey,
    sortAsc
  );
}

describe('filterAndSortPlanets - planet attributes', () => {
  it('orders environments by quality in both directions', () => {
    const planets = ['gaia', 'radiated', 'toxic', 'arid', 'desert'].map((environment, i) =>
      planet({ environment }, i)
    );
    expect(sort(planets, 'environment').map((p) => p.environment)).toEqual([
      'radiated',
      'toxic',
      'desert',
      'arid',
      'gaia',
    ]);
    expect(sort(planets, 'environment', false).map((p) => p.environment)).toEqual([
      'gaia',
      'arid',
      'desert',
      'toxic',
      'radiated',
    ]);
  });

  it('uses maximum population for unowned planets and current population for owned ones', () => {
    const planets = [
      planet({ name: 'Unowned large', owner_id: null, population: 0, max_pop: 20 }, 0),
      planet({ name: 'Owned', population: 10, max_pop: 30 }, 1),
      planet({ name: 'Unowned small', owner_id: null, population: 0, max_pop: 5 }, 2),
    ];
    expect(sort(planets, 'population').map((p) => p.name)).toEqual([
      'Unowned small',
      'Owned',
      'Unowned large',
    ]);
    expect(sort(planets, 'population', false).map((p) => p.name)).toEqual([
      'Unowned large',
      'Owned',
      'Unowned small',
    ]);
  });

  it('orders special effects by configured bonuses, including combined and unknown traits', () => {
    const planets = [
      planet({ special: 'ultra-rich' }, 0),
      planet({ special: 'none' }, 1),
      planet({ special: 'poor' }, 2),
      planet({ special: 'rich, fertile' }, 3),
      planet({ special: 'ultra-poor' }, 4),
      planet({ special: 'hostile' }, 5),
      planet({ special: 'mystery' }, 6),
      planet({ special: 'fertile' }, 7),
    ];
    const ascending = [
      'ultra-poor',
      'poor',
      'hostile',
      'none',
      'mystery',
      'fertile',
      'rich, fertile',
      'ultra-rich',
    ];
    expect(sort(planets, 'special').map((p) => p.special)).toEqual(ascending);
    expect(sort(planets, 'special', false).map((p) => p.special)).toEqual([
      'ultra-rich',
      'rich, fertile',
      'fertile',
      'none',
      'mystery',
      'hostile',
      'poor',
      'ultra-poor',
    ]);
  });
});

describe('filterAndSortPlanets - system ship production', () => {
  it('totals all same-owner planets in a system before filtering', () => {
    const planets = [
      planet({ name: 'Match A', star_id: 1, shipResources: 20 }, 0),
      planet({ name: 'Hidden', star_id: 1, shipResources: 80 }, 1),
      planet({ name: 'Match B', star_id: 2, shipResources: 50 }, 2),
      planet({ name: 'Enemy', star_id: 2, owner_id: 2, shipResources: 100 }, 3),
      planet({ name: 'Unowned', star_id: 1, owner_id: null, shipResources: 100 }, 4),
    ];
    const filter = (asc: boolean) =>
      filterAndSortPlanets(
        planets,
        defaultOptions,
        '',
        'mine',
        'all',
        'all',
        'all',
        'systemShip',
        asc
      ).map((p) => p.name);
    expect(filter(true)).toEqual(['Match B', 'Match A', 'Hidden']);
    expect(filter(false)).toEqual(['Match A', 'Hidden', 'Match B']);
    expect(
      filterAndSortPlanets(
        planets,
        defaultOptions,
        'match',
        'mine',
        'all',
        'all',
        'all',
        'systemShip',
        true
      ).map((p) => p.name)
    ).toEqual(['Match B', 'Match A']);
  });
});

// ── Sorting by output ────────────────────────────────────────────────────────

describe('filterAndSortPlanets - research sort', () => {
  it('sorts by research output ascending', () => {
    const planets = [
      planet({
        name: 'Low',
        researchResources: 20,
        stats: {
          current_gdp: 100,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
      planet({
        name: 'High',
        researchResources: 50,
        stats: {
          current_gdp: 100,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
    ];
    const result = sort(planets, 'research', true);
    expect(result[0].name).toBe('Low');
    expect(result[1].name).toBe('High');
  });

  it('sorts by research output descending', () => {
    const planets = [
      planet({
        name: 'Low',
        researchResources: 20,
        stats: {
          current_gdp: 100,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
      planet({
        name: 'High',
        researchResources: 50,
        stats: {
          current_gdp: 100,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
    ];
    const result = sort(planets, 'research', false);
    expect(result[0].name).toBe('High');
    expect(result[1].name).toBe('Low');
  });

  it('accounts for research slider being 0', () => {
    const planets = [
      planet({
        name: 'Some',
        researchResources: 30,
        stats: {
          current_gdp: 100,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
      planet({
        name: 'None',
        researchResources: 0,
        stats: {
          current_gdp: 100,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
    ];
    const result = sort(planets, 'research', true);
    expect(result[0].name).toBe('None');
    expect(result[1].name).toBe('Some');
  });

  it('accounts for research slider vs population in research output', () => {
    const planets = [
      planet({
        name: 'A',
        researchResources: 50,
        population: 5,
        stats: {
          current_gdp: 100,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
      planet({
        name: 'B',
        researchResources: 30,
        population: 5,
        stats: {
          current_gdp: 200,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
    ];
    const result = sort(planets, 'research', true);
    expect(result[0].name).toBe('B');
    expect(result[1].name).toBe('A');
  });
});

describe('filterAndSortPlanets - ship sort', () => {
  it('sorts by ship production per turn', () => {
    const planets = [
      planet({
        name: 'Low',
        shipResources: 20,
        stats: {
          current_gdp: 100,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
      planet({
        name: 'High',
        shipResources: 50,
        stats: {
          current_gdp: 100,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
    ];
    const result = sort(planets, 'ship', true);
    expect(result[0].name).toBe('Low');
    expect(result[1].name).toBe('High');
  });

  it('accounts for current_gdp in ship production', () => {
    const planets = [
      planet({
        name: 'Low GDP',
        shipResources: 100,
        stats: {
          current_gdp: 50,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
      planet({
        name: 'Higher output',
        shipResources: 50,
        stats: {
          current_gdp: 150,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
    ];
    const result = sort(planets, 'ship', true);
    expect(result[0].name).toBe('Low GDP');
    expect(result[1].name).toBe('Higher output');
  });

  it('handles zero ship slider', () => {
    const planets = [
      planet({
        name: 'Zero',
        shipResources: 0,
        stats: {
          current_gdp: 100,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
      planet({
        name: 'NonZero',
        shipResources: 10,
        stats: {
          current_gdp: 100,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
    ];
    const result = sort(planets, 'ship', true);
    expect(result[0].name).toBe('Zero');
    expect(result[1].name).toBe('NonZero');
  });
});

describe('filterAndSortPlanets - eco sort', () => {
  it('sorts by eco spending per turn', () => {
    const planets = [
      planet({
        name: 'Low',
        ecoResources: 30,
        stats: {
          current_gdp: 100,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
      planet({
        name: 'High',
        ecoResources: 80,
        stats: {
          current_gdp: 100,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
    ];
    const result = sort(planets, 'eco', true);
    expect(result[0].name).toBe('Low');
    expect(result[1].name).toBe('High');
  });

  it('accounts for current_gdp in eco spending', () => {
    const planets = [
      planet({
        name: 'Low',
        ecoResources: 50,
        stats: {
          current_gdp: 60,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
      planet({
        name: 'High',
        ecoResources: 30,
        stats: {
          current_gdp: 200,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
    ];
    const result = sort(planets, 'eco', true);
    expect(result[0].name).toBe('Low');
    expect(result[1].name).toBe('High');
  });
});

describe('filterAndSortPlanets - defenseOutput sort', () => {
  it('sorts by defense production per turn', () => {
    const planets = [
      planet({
        name: 'Low',
        defenseResources: 20,
        stats: {
          current_gdp: 100,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
      planet({
        name: 'High',
        defenseResources: 60,
        stats: {
          current_gdp: 100,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
    ];
    const result = sort(planets, 'defenseOutput', true);
    expect(result[0].name).toBe('Low');
    expect(result[1].name).toBe('High');
  });

  it('accounts for current_gdp in defense production', () => {
    const planets = [
      planet({
        name: 'Low',
        defenseResources: 100,
        stats: {
          current_gdp: 30,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
      planet({
        name: 'High',
        defenseResources: 20,
        stats: {
          current_gdp: 300,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
    ];
    const result = sort(planets, 'defenseOutput', true);
    expect(result[0].name).toBe('Low');
    expect(result[1].name).toBe('High');
  });

  it('sorts defenseOutput descending', () => {
    const planets = [
      planet({
        name: 'Low',
        defenseResources: 20,
        stats: {
          current_gdp: 100,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
      planet({
        name: 'High',
        defenseResources: 60,
        stats: {
          current_gdp: 100,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
    ];
    const result = sort(planets, 'defenseOutput', false);
    expect(result[0].name).toBe('High');
    expect(result[1].name).toBe('Low');
  });
});

// ── Existing sort keys still work ────────────────────────────────────────────

describe('filterAndSortPlanets - existing sort keys', () => {
  it('sorts by name ascending', () => {
    const planets = [planet({ name: 'Zebra' }), planet({ name: 'Alpha' })];
    const result = sort(planets, 'name', true);
    expect(result[0].name).toBe('Alpha');
  });

  it('sorts by population ascending', () => {
    const planets = [planet({ population: 10 }), planet({ population: 2 })];
    const result = sort(planets, 'population', true);
    expect(result[0].population).toBe(2);
  });

  it('sorts by gdp ascending', () => {
    const planets = [
      planet({
        stats: {
          current_gdp: 200,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
      planet({
        stats: {
          current_gdp: 50,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
    ];
    const result = sort(planets, 'gdp', true);
    expect(result[1].stats.current_gdp).toBe(200);
  });

  it('sorts by industry ascending', () => {
    const planets = [planet({ industry: 80 }), planet({ industry: 20 })];
    const result = sort(planets, 'industry', true);
    expect(result[0].industry).toBe(20);
  });

  it('sorts by defense ascending', () => {
    const planets = [planet({ defense: 500 }), planet({ defense: 100 })];
    const result = sort(planets, 'defense', true);
    expect(result[0].defense).toBe(100);
  });

  it('sorts by pollution ascending', () => {
    const planets = [planet({ pollution: 30 }), planet({ pollution: 70 })];
    const result = sort(planets, 'pollution', true);
    expect(result[0].pollution).toBe(30);
  });

  it('sorts by environment', () => {
    const planets = [
      planet({ environment: 'ocean' }),
      planet({ environment: 'terran' }),
      planet({ environment: 'arid' }),
    ];
    const result = sort(planets, 'environment', true);
    expect(result[0].environment).toBe('arid');
    expect(result[2].environment).toBe('terran');
  });
});

// ── Filtering ────────────────────────────────────────────────────────────────

describe('filterAndSortPlanets - filtering', () => {
  it('filters by search query', () => {
    const planets = [planet({ name: 'Earth' }), planet({ name: 'Mars' })];
    const f = defaultFilters();
    const result = filterAndSortPlanets(
      planets,
      defaultOptions,
      'ear',
      f.ownershipFilter,
      f.envFilter,
      f.sizeFilter,
      f.focusFilter,
      'name',
      true
    );
    expect(result.length).toBe(1);
    expect(result[0].name).toBe('Earth');
  });

  it('filters by ownership - mine', () => {
    const planets = [
      planet({ owner_id: 1, name: 'Mine' }),
      planet({ owner_id: 2, name: 'Other' }),
      planet({ owner_id: null, name: 'None' }),
    ];
    const f = defaultFilters();
    const result = filterAndSortPlanets(
      planets,
      defaultOptions,
      f.searchQuery,
      'mine',
      f.envFilter,
      f.sizeFilter,
      f.focusFilter,
      'name',
      true
    );
    expect(result.length).toBe(1);
    expect(result[0].name).toBe('Mine');
  });

  it('filters by ownership - unowned', () => {
    const planets = [
      planet({ owner_id: 1, name: 'Mine' }),
      planet({ owner_id: null, name: 'Free' }),
    ];
    const f = defaultFilters();
    const result = filterAndSortPlanets(
      planets,
      defaultOptions,
      f.searchQuery,
      'unowned',
      f.envFilter,
      f.sizeFilter,
      f.focusFilter,
      'name',
      true
    );
    expect(result.length).toBe(1);
    expect(result[0].name).toBe('Free');
  });

  it('filters by ownership - others', () => {
    const planets = [
      planet({ owner_id: 1, name: 'Mine' }),
      planet({ owner_id: 2, name: 'Other' }),
      planet({ owner_id: null, name: 'None' }),
    ];
    const f = defaultFilters();
    const result = filterAndSortPlanets(
      planets,
      defaultOptions,
      f.searchQuery,
      'others',
      f.envFilter,
      f.sizeFilter,
      f.focusFilter,
      'name',
      true
    );
    expect(result.length).toBe(1);
    expect(result[0].name).toBe('Other');
  });

  it('filters by environment', () => {
    const planets = [planet({ environment: 'terran' }), planet({ environment: 'arid' })];
    const f = defaultFilters();
    const result = filterAndSortPlanets(
      planets,
      defaultOptions,
      f.searchQuery,
      f.ownershipFilter,
      'arid',
      f.sizeFilter,
      f.focusFilter,
      'name',
      true
    );
    expect(result.length).toBe(1);
    expect(result[0].environment).toBe('arid');
  });

  it('filters by size', () => {
    const planets = [planet({ size: 'small' }), planet({ size: 'giant' })];
    const f = defaultFilters();
    const result = filterAndSortPlanets(
      planets,
      defaultOptions,
      f.searchQuery,
      f.ownershipFilter,
      f.envFilter,
      'giant',
      f.focusFilter,
      'name',
      true
    );
    expect(result.length).toBe(1);
    expect(result[0].size).toBe('giant');
  });

  it('filters by focus', () => {
    const planets = [planet({ focus: 'shipResources' }), planet({ focus: 'researchResources' })];
    const f = defaultFilters();
    const result = filterAndSortPlanets(
      planets,
      defaultOptions,
      f.searchQuery,
      f.ownershipFilter,
      f.envFilter,
      f.sizeFilter,
      'researchResources',
      'name',
      true
    );
    expect(result.length).toBe(1);
    expect(result[0].focus).toBe('researchResources');
  });
});

// ── Edge cases ──────────────────────────────────────────────────────────────

describe('filterAndSortPlanets - edge cases', () => {
  it('handles empty planets array', () => {
    const result = sort([], 'name');
    expect(result).toEqual([]);
  });

  it('does not mutate input array', () => {
    const planets = [planet({ population: 10 }), planet({ population: 2 })];
    sort(planets, 'population', true);
    expect(planets[0].population).toBe(10);
    expect(planets[1].population).toBe(2);
  });

  it('handles missing stats gracefully', () => {
    const planets = [
      planet({
        stats: {
          current_gdp: 0,
          useable_industry: 0,
          max_industry: 100,
          clean_eco_cost: 5,
          bonus: { gdp: 1, research: 0.1, pop_growth: 0 },
        },
      }),
    ];
    const result = sort(planets, 'ship', true);
    expect(result.length).toBe(1);
  });
});
