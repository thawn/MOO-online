import { describe, it, expect, vi } from 'vitest';
import {
  detectWasteWarnings,
  computeEcoFix,
  applyEcoSliderFix,
  computeShipWasteMap,
  getHighlightForPlanet,
} from '../wasteWarnings.js';
import type { WasteWarning, SliderKey } from '@mooo/shared';
import type { PlanetWithStats, Player, ApiResearchState } from '@mooo/shared';
import { detectResourceWaste } from '@mooo/shared';
import { buildEffectivePlanetAllocations } from '../effectiveAllocations.js';

// ── Fixtures ─────────────────────────────────────────────────────────────────

function makePlanet(
  id: number,
  starId: number,
  ownerId: number | null = 1,
  extra: Partial<PlanetWithStats> = {}
): PlanetWithStats {
  return {
    id,
    star_id: starId,
    name: `Planet ${id}`,
    environment: 'terran',
    size: 'medium',
    special: 'none',
    max_pop: 9.6,
    owner_id: ownerId,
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
      useable_industry: 50,
      max_industry: 100,
      current_gdp: 500,
      clean_eco_cost: 10,
      bonus: { gdp: 0, research: 0, pop_growth: 0 },
    },
    ...extra,
  };
}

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
    troop_attack: 1.0,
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
    status: 'active' as const,
    surrender_chance: 0.2,
    xeno_friendliness: 1.0,
    credits_per_gdp: 0.2,
    credits: 0,
    aggression_factor: 1.0,
    war_threshold_pp: 1000,
    ai_difficulty: 'medium',
    colonizable_env: ['terran'],
    ...overrides,
  };
}

function makeResearchState(
  visibleTechs: any[] = [],
  researchedTechIds: number[] = []
): ApiResearchState {
  return {
    points: 0,
    researchPerTurn: 0,
    allocation: {
      industry: 0,
      research: 0,
      defense: 0,
      planetology: 0,
      propulsion: 0,
      focus: 'research',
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
    researchedTechIds,
    visibleTechs,
    completedTechs: [],
  };
}

function fullSliders(): Record<SliderKey, number> {
  return {
    shipResources: 0,
    defenseResources: 0,
    industryResources: 100,
    ecoResources: 0,
    researchResources: 0,
  };
}

function allocation(sliders: Record<SliderKey, number>, governed = false) {
  return {
    sliders,
    focus: 'industryResources' as SliderKey,
    governor: governed ? ('ship' as const) : null,
    governed,
  };
}

vi.mock('@mooo/shared', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    detectResourceWaste: vi.fn((_params: any): WasteWarning[] => []),
    computeTechBonuses: (_studiedTechs: any[]): any => ({}),
  };
});

// ── detectWasteWarnings ─────────────────────────────────────────────────────

describe('detectWasteWarnings', () => {
  it.each([
    { saved: 50, live: 0, serverOutput: 2.5, expected: 0 },
    { saved: 0, live: 50, serverOutput: 0, expected: 2.5 },
  ])(
    'uses live research output when the planet slider changes from $saved to $live',
    ({ saved, live, serverOutput, expected }) => {
      const researchState = { ...makeResearchState(), researchPerTurn: serverOutput };
      detectWasteWarnings({
        ownedPlanets: [makePlanet(1, 10, 1, { researchResources: saved })],
        currentPlayerData: makePlayer(),
        planetSpecials: [],
        buildQueues: {},
        researchState,
        hullSizes: [],
        shipComponents: [],
        planetAllocations: {
          1: allocation({ ...fullSliders(), researchResources: live }),
        },
      });

      expect(vi.mocked(detectResourceWaste).mock.lastCall?.[0].research.researchPerTurn).toBe(
        expected
      );
      expect(researchState.researchPerTurn).toBe(serverOutput);
    }
  );

  it('passes the effective governor allocation to waste detection', () => {
    detectWasteWarnings({
      ownedPlanets: [
        makePlanet(1, 10, 1, { industry: 100, industryResources: 100, shipResources: 0 }),
      ],
      currentPlayerData: makePlayer(),
      planetSpecials: [],
      buildQueues: {},
      researchState: makeResearchState([]),
      hullSizes: [],
      shipComponents: [],
      planetAllocations: {
        1: allocation({ ...fullSliders(), shipResources: 100, industryResources: 0 }, true),
      },
    });
    const call = vi.mocked(detectResourceWaste).mock.lastCall?.[0];
    expect(call?.planets[0].shipResources).toBe(100);
    expect(call?.planets[0].industryResources).toBe(0);
    expect(call?.governedPlanetIds?.has(1)).toBe(true);
  });

  it('resolves ship governor to ships after industry caps even when persisted sliders are ramp-up', () => {
    const planet = makePlanet(1, 10, 1, {
      governor: 'ship',
      industry: 100,
      industryResources: 100,
      shipResources: 0,
    } as Partial<PlanetWithStats>);
    const allocations = buildEffectivePlanetAllocations({
      planets: [planet],
      stars: [{ id: 10, governor: 'inherit', governor_defense_target: 1 } as any],
      player: makePlayer({ governors_enabled: 1, empire_governor: 'none' }),
      planetSpecials: [],
      planetEnvironments: [],
      planetSizes: [],
      techBonuses: {},
      livePlanetSliders: {},
      pendingPlanetUpdates: {},
    });
    expect(allocations[1].governed).toBe(true);
    expect(allocations[1].sliders.shipResources).toBeGreaterThan(0);
    expect(allocations[1].sliders.industryResources).toBe(0);
  });

  it('returns empty array by default', () => {
    const params = {
      ownedPlanets: [],
      currentPlayerData: makePlayer(),
      planetSpecials: [],
      buildQueues: {},
      researchState: makeResearchState([]),
      hullSizes: [],
      shipComponents: [],
      planetAllocations: {},
    };
    const result = detectWasteWarnings(params);
    expect(result).toEqual([]);
  });

  it('applies live planet sliders', () => {
    const planet = makePlanet(1, 10, 1, { ecoResources: 0, industryResources: 100 });
    const params = {
      ownedPlanets: [planet],
      currentPlayerData: makePlayer(),
      planetSpecials: [],
      buildQueues: {},
      researchState: makeResearchState([]),
      hullSizes: [],
      shipComponents: [],
      planetAllocations: {
        1: allocation({ ...fullSliders(), ecoResources: 20, industryResources: 80 }),
      },
    };
    const result = detectWasteWarnings(params);
    expect(result).toBeInstanceOf(Array);
  });

  it('handles multiple planets', () => {
    const planets = [makePlanet(1, 10, 1), makePlanet(2, 20, 1)];
    const params = {
      ownedPlanets: planets,
      currentPlayerData: makePlayer(),
      planetSpecials: [],
      buildQueues: {},
      researchState: makeResearchState([]),
      hullSizes: [],
      shipComponents: [],
      planetAllocations: {},
    };
    const result = detectWasteWarnings(params);
    expect(result).toBeInstanceOf(Array);
  });
});

// ── computeEcoFix ───────────────────────────────────────────────────────────

describe('computeEcoFix', () => {
  it('reaches the suggested value when ecology is focused', () => {
    const warning: WasteWarning = {
      type: 'pollution-accumulation',
      planetId: 1,
      sliderKey: 'ecoResources',
      message: '',
      wastedAmount: 5,
      suggestedFixValue: 20,
    };
    const planet = makePlanet(1, 10, 1, { focus: 'ecoResources' });
    const result = computeEcoFix(warning, planet, undefined);
    expect(result.success).toBe(true);
    expect(result.newSliders?.ecoResources).toBeCloseTo(20);
    expect(result.newSliders?.industryResources).toBeCloseTo(80);
  });

  it('returns failure for non-eco warnings', () => {
    const warning = {
      type: 'industry-max' as const,
      planetId: 1,
      starId: 10,
      sliderKey: 'industryResources' as SliderKey,
      message: 'No warning',
      wastedAmount: 5,
    };
    const planet = makePlanet(1, 10);
    const result = computeEcoFix(warning, planet, undefined);
    expect(result.success).toBe(false);
  });

  it('returns failure when no suggested fix value', () => {
    const warning = {
      type: 'eco-drain' as const,
      planetId: 1,
      starId: 10,
      sliderKey: 'ecoResources' as SliderKey,
      message: 'No warning',
      wastedAmount: 5,
    };
    const planet = makePlanet(1, 10);
    const result = computeEcoFix(warning, planet, undefined);
    expect(result.success).toBe(false);
  });

  it('returns success for valid eco fix', () => {
    const warning = {
      type: 'eco-drain' as const,
      planetId: 1,
      starId: 10,
      sliderKey: 'ecoResources' as SliderKey,
      message: 'Reduce eco waste',
      wastedAmount: 5,
      suggestedFixValue: 20,
    };
    const planet = makePlanet(1, 10, 1, { ecoResources: 0, industryResources: 100 });
    const result = computeEcoFix(warning, planet, undefined);
    expect(result.success).toBe(true);
  });

  it('updates existing sliders', () => {
    const warning = {
      type: 'eco-drain' as const,
      planetId: 1,
      starId: 10,
      sliderKey: 'ecoResources' as SliderKey,
      message: 'Reduce eco waste',
      wastedAmount: 5,
      suggestedFixValue: 25,
    };
    const planet = makePlanet(1, 10, 1, {
      ecoResources: 0,
      industryResources: 100,
      shipResources: 50,
      defenseResources: 30,
      researchResources: 20,
    });
    const currentSliders: Record<SliderKey, number> = {
      shipResources: 40,
      defenseResources: 30,
      industryResources: 30,
      ecoResources: 0,
      researchResources: 0,
    };
    const result = computeEcoFix(warning, planet, currentSliders);
    expect(result.success).toBe(true);
    expect(result.newSliders?.ecoResources).toBe(25);
  });

  it('returns failure for non-eco warnings with no slider key', () => {
    const warning = {
      type: 'eco-drain' as const,
      planetId: 1,
      starId: 10,
      sliderKey: undefined as unknown as SliderKey,
      message: 'No slider',
      wastedAmount: 5,
      suggestedFixValue: 20,
    };
    const planet = makePlanet(1, 10, 1, { ecoResources: 0, industryResources: 100 });
    const result = computeEcoFix(warning, planet, undefined);
    expect(result.success).toBe(false);
  });
});

describe('applyEcoSliderFix', () => {
  it('redistributes shortages across remaining unlocked sliders', () => {
    const sliders = {
      shipResources: 2,
      defenseResources: 8,
      industryResources: 60,
      ecoResources: 10,
      researchResources: 20,
    };
    const result = applyEcoSliderFix(sliders, 50, 'ecoResources', new Set(['researchResources']));
    expect(result.ecoResources).toBeCloseTo(50);
    expect(result.researchResources).toBe(20);
    expect(result.shipResources).toBe(0);
    expect(result.defenseResources).toBe(0);
    expect(result.industryResources).toBeCloseTo(30);
    expect(Object.values(result).reduce((sum, value) => sum + value, 0)).toBeCloseTo(100);
    expect(sliders.ecoResources).toBe(10);
  });

  it('stops at the maximum available without changing locked allocations', () => {
    const sliders = { ...fullSliders(), industryResources: 20, researchResources: 80 };
    const result = applyEcoSliderFix(sliders, 30, 'ecoResources', new Set(['researchResources']));
    expect(result.ecoResources).toBeCloseTo(20);
    expect(result.industryResources).toBeCloseTo(0);
    expect(result.researchResources).toBe(80);
  });

  it('preserves ordinary non-focus slider behavior', () => {
    const result = applyEcoSliderFix(fullSliders(), 20, 'industryResources', new Set());
    expect(result.ecoResources).toBe(20);
    expect(result.industryResources).toBe(80);
  });
});

// ── computeShipWasteMap ─────────────────────────────────────────────────────

describe('computeShipWasteMap', () => {
  it('returns empty map for no warnings', () => {
    const result = computeShipWasteMap([]);
    expect(result.size).toBe(0);
  });

  it('excludes non-ship waste types', () => {
    const warnings = [
      {
        type: 'industry-max' as const,
        planetId: 1,
        starId: 10,
        sliderKey: 'industryResources' as SliderKey,
        message: 'No warning',
        wastedAmount: 5,
      },
    ];
    const result = computeShipWasteMap(warnings as WasteWarning[]);
    expect(result.size).toBe(0);
  });

  it('includes ship-no-queue warnings', () => {
    const warnings = [
      {
        type: 'ship-no-queue' as const,
        planetId: 1,
        starId: 10,
        sliderKey: 'shipResources' as SliderKey,
        message: 'No warning',
        wastedAmount: 5,
      },
    ];
    const result = computeShipWasteMap(warnings as WasteWarning[]);
    expect(result.get(10)).toBe(true);
    expect(result.size).toBe(1);
  });

  it('includes ship-excess warnings', () => {
    const warnings = [
      {
        type: 'ship-excess' as const,
        planetId: 1,
        starId: 20,
        sliderKey: 'shipResources' as SliderKey,
        message: 'No warning',
        wastedAmount: 5,
      },
    ];
    const result = computeShipWasteMap(warnings as WasteWarning[]);
    expect(result.get(20)).toBe(true);
    expect(result.size).toBe(1);
  });

  it('deduplicates same star', () => {
    const warnings: WasteWarning[] = [
      {
        type: 'ship-no-queue',
        planetId: 1,
        starId: 10,
        sliderKey: 'shipResources',
        message: '',
        wastedAmount: 1,
      },
      {
        type: 'ship-excess',
        planetId: 2,
        starId: 10,
        sliderKey: 'shipResources',
        message: '',
        wastedAmount: 1,
      },
    ];
    const result = computeShipWasteMap(warnings);
    expect(result.get(10)).toBe(true);
    expect(result.size).toBe(1);
  });
});

// ── getHighlightForPlanet ──────────────────────────────────────────────────

describe('getHighlightForPlanet', () => {
  it('returns null when no warnings', () => {
    const result = getHighlightForPlanet([], 1);
    expect(result).toBe(null);
  });

  it('returns null when no matching planet', () => {
    const warnings = [
      {
        type: 'eco-drain' as const,
        planetId: 99,
        starId: 10,
        sliderKey: 'ecoResources' as SliderKey,
        message: 'No warning',
        wastedAmount: 5,
      },
    ];
    const result = getHighlightForPlanet(warnings as WasteWarning[], 1);
    expect(result).toBe(null);
  });

  it('returns slider key when matching warning found', () => {
    const warnings = [
      {
        type: 'eco-drain' as const,
        planetId: 1,
        starId: 10,
        sliderKey: 'ecoResources' as SliderKey,
        message: 'Reduce eco waste',
        wastedAmount: 5,
      },
    ];
    const result = getHighlightForPlanet(warnings as WasteWarning[], 1);
    expect(result).toBe('ecoResources');
  });

  it('picks first matching warning', () => {
    const warnings = [
      {
        type: 'eco-drain' as const,
        planetId: 1,
        starId: 10,
        sliderKey: 'ecoResources' as SliderKey,
        message: 'First',
        wastedAmount: 5,
      },
      {
        type: 'industry-max' as const,
        planetId: 1,
        starId: 10,
        sliderKey: 'industryResources' as SliderKey,
        message: 'Second',
        wastedAmount: 5,
      },
    ];
    const result = getHighlightForPlanet(warnings as WasteWarning[], 1);
    expect(result).toBe('ecoResources');
  });

  it('returns null when warning has no slider key', () => {
    const warnings = [
      {
        type: 'eco-drain' as const,
        planetId: 1,
        starId: 10,
        sliderKey: undefined,
        message: 'No slider',
        wastedAmount: 5,
      },
    ];
    const result = getHighlightForPlanet(warnings as WasteWarning[], 1);
    expect(result).toBe(null);
  });
});
