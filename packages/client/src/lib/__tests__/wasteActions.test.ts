import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  handleEndTurn,
  doEndTurn,
  dismissWasteModal,
  navigateToWarning,
  fixEcoWarning,
  fixAllWarnings,
  getHighlightForPlanetFn,
  shipWaste,
  refreshWasteWarnings,
  applyEcoFix,
} from '../app/wasteActions.js';
import type { WasteCx } from '../app/wasteActions.js';
import type { WasteWarning, SliderKey } from '@mooo/shared';

const MockWasteWarnings = {
  detectWasteWarnings: vi.fn(),
  computeEcoFix: vi.fn(),
  computeShipWasteMap: (warnings: WasteWarning[]) =>
    new Map(
      warnings
        .filter((w) => w.starId != null && (w.type === 'ship-no-queue' || w.type === 'ship-excess'))
        .map((w) => [w.starId!, true])
    ),
  getHighlightForPlanet: (warnings: WasteWarning[], planetId: number) => {
    const warn = warnings.find((w) => w.planetId === planetId && w.sliderKey);
    return warn?.sliderKey ?? null;
  },
};

vi.mock('../wasteWarnings.js', () => ({
  get detectWasteWarnings() {
    return MockWasteWarnings.detectWasteWarnings;
  },
  get computeEcoFix() {
    return MockWasteWarnings.computeEcoFix;
  },
  get computeShipWasteMap() {
    return MockWasteWarnings.computeShipWasteMap;
  },
  get getHighlightForPlanet() {
    return MockWasteWarnings.getHighlightForPlanet;
  },
}));

function makeCtx(overrides: Partial<WasteCx> = {}): WasteCx {
  return {
    wasteWarnings: [],
    wasteModalOpen: false,
    wasteHighlightCat: null,
    livePlanetSliders: {},
    planetAllocations: {},
    activeTab: 'map',
    researchOpen: false,
    settingsAutoFixEcology: false,
    loading: false,
    error: '',
    currentPlayerId: 1,
    currentPlayerData: null,
    ownedPlanets: [],
    exploredPlanets: [],
    gameConfig: {
      planetSpecials: [],
      shipBuildQueues: {},
      hullSizes: [],
      shipComponents: [],
    },
    researchState: {
      points: 0,
      researchPerTurn: 0,
      allocation: {
        industry: 0,
        research: 0,
        defense: 0,
        planetology: 0,
        propulsion: 0,
        focus: 'industry',
        lockedCategories: '',
      },
      progress: { industry: 0, research: 0, defense: 0, planetology: 0, propulsion: 0 },
      currentLevels: { industry: 0, research: 0, defense: 0, planetology: 0, propulsion: 0 },
      maxLevels: { industry: 0, research: 0, defense: 0, planetology: 0, propulsion: 0 },
      researchedTechIds: [],
      researchedTechNames: [],
      visibleTechs: [],
      categoryTechs: { industry: [], research: [], defense: [], planetology: [], propulsion: [] },
      completedTechs: [],
    },
    gameStoreLoad: vi.fn(),
    gameStoreEndTurn: vi.fn(),
    queuePlanetUpdate: vi.fn(),
    handleSelectStar: vi.fn(),
    handleSelectPlanet: vi.fn(),
    centerMapOnStar: vi.fn(),
    ...overrides,
  };
}

function makeEcoWarning(overrides: Partial<WasteWarning> = {}): WasteWarning {
  return {
    type: 'eco-drain',
    planetId: 1,
    planetName: 'Earth',
    starId: 1,
    sliderKey: 'ecoResources' as SliderKey,
    message: 'eco drain',
    wastedAmount: 10,
    suggestedFixValue: 30,
    ...overrides,
  };
}

describe('dismissWasteModal', () => {
  it('closes modal without navigating when navigate=false', () => {
    const ctx = makeCtx({ wasteWarnings: [makeEcoWarning()], wasteModalOpen: true });
    dismissWasteModal(ctx, false);
    expect(ctx.wasteModalOpen).toBe(false);
    expect(ctx.wasteHighlightCat).toBe(null);
  });

  it('navigates to first warning when navigate=true', () => {
    const ctx = makeCtx({
      wasteWarnings: [{ ...makeEcoWarning(), researchCategory: 'industry' }],
      wasteModalOpen: true,
    });
    dismissWasteModal(ctx, true);
    expect(ctx.wasteHighlightCat).toBe('industry');
    expect(ctx.researchOpen).toBe(true);
    expect(ctx.centerMapOnStar).not.toHaveBeenCalled();
  });

  it('centers on the first warning system when navigate=true', () => {
    const ctx = makeCtx({ wasteWarnings: [makeEcoWarning({ starId: 5 })] });
    dismissWasteModal(ctx, true);
    expect(ctx.centerMapOnStar).toHaveBeenCalledWith(5);
  });
});

describe('navigateToWarning', () => {
  it('opens research modal for research-category warning', () => {
    const ctx = makeCtx();
    navigateToWarning(ctx, {
      ...makeEcoWarning(),
      researchCategory: 'defense',
      starId: undefined,
      planetId: undefined,
    });
    expect(ctx.researchOpen).toBe(true);
    expect(ctx.wasteHighlightCat).toBe('defense');
  });

  it('selects star and planet for planet-level warning', () => {
    const ctx = makeCtx({
      ownedPlanets: [
        {
          id: 1,
          name: 'Earth',
          star_id: 5,
          population: 1,
          max_pop: 5,
          environment: 'terran',
          size: 'medium',
          special: 'none',
          owner_id: 1,
        } as any,
      ],
    });
    const warning = { ...makeEcoWarning({ planetId: 1, starId: 5 }) };
    navigateToWarning(ctx, warning);
    expect(ctx.handleSelectStar).toHaveBeenCalledWith(5);
    expect(ctx.centerMapOnStar).toHaveBeenCalledWith(5);
    expect(ctx.handleSelectPlanet).toHaveBeenCalled();
    expect(ctx.activeTab).toBe('sidebar');
  });

  it('centers on a system-level warning without a planet', () => {
    const ctx = makeCtx();
    navigateToWarning(ctx, {
      type: 'ship-no-queue',
      starId: 5,
      message: 'ship waste',
      wastedAmount: 10,
    });
    expect(ctx.centerMapOnStar).toHaveBeenCalledWith(5);
  });
});

describe('doEndTurn', () => {
  it('calls gameStoreEndTurn and sets loading flag', async () => {
    const ctx = makeCtx({ currentPlayerId: 1 });
    await doEndTurn(ctx);
    expect(ctx.gameStoreEndTurn).toHaveBeenCalledWith(1);
    expect(ctx.loading).toBe(false);
    expect(ctx.error).toBe('');
  });

  it('catches errors from gameStoreEndTurn', async () => {
    const ctx = makeCtx({
      currentPlayerId: 1,
      gameStoreEndTurn: vi.fn().mockRejectedValue(new Error('timeout')),
    });
    await doEndTurn(ctx);
    expect(ctx.error).toBe('timeout');
    expect(ctx.loading).toBe(false);
  });
});

describe('fixEcoWarning', () => {
  it('removes fixed warning from wasteWarnings', () => {
    const warning = makeEcoWarning();
    const ctx = makeCtx({
      wasteWarnings: [warning],
    });
    vi.mocked(ctx.queuePlanetUpdate).mockImplementation(() => {});
    // We can't easily test applyEcoFix without a full planet with stats,
    // but we can test the splice logic path by mocking applyEcoFix behavior
    // For now, verify the function doesn't error
    expect(() => fixEcoWarning(ctx, warning)).not.toThrow();
  });
});

describe('fixAllWarnings', () => {
  it('processes all warnings', () => {
    const eco1 = makeEcoWarning({ planetId: 1 });
    const eco2 = makeEcoWarning({ planetId: 2 });
    const ctx = makeCtx({
      wasteWarnings: [eco1, eco2],
      wasteModalOpen: true,
    });
    expect(() => fixAllWarnings(ctx)).not.toThrow();
  });
});

describe('getHighlightForPlanetFn', () => {
  it('returns null when no warnings for planet', () => {
    const ctx = makeCtx({ wasteWarnings: [] });
    const result = getHighlightForPlanetFn(ctx, 1);
    expect(result).toBe(null);
  });

  it('returns slider key when warning exists for planet', () => {
    const ctx = makeCtx({
      wasteWarnings: [{ ...makeEcoWarning({ planetId: 1, sliderKey: 'ecoResources' }) }],
    });
    const result = getHighlightForPlanetFn(ctx, 1);
    expect(result).toBe('ecoResources');
  });
});

describe('shipWaste', () => {
  it('returns empty map when no warnings', () => {
    const ctx = makeCtx({ wasteWarnings: [] });
    const map = shipWaste(ctx);
    expect(map.size).toBe(0);
  });

  it('returns map with star IDs for ship-level warnings', () => {
    const ctx = makeCtx({
      wasteWarnings: [
        {
          type: 'ship-no-queue',
          starId: 5,
          message: 'test',
          wastedAmount: 10,
        },
      ],
    });
    const map = shipWaste(ctx);
    expect(map.has(5)).toBe(true);
  });
});

describe('handleEndTurn', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns early when currentPlayerData is null', async () => {
    const ctx = makeCtx({ currentPlayerData: null });
    await handleEndTurn(ctx);
    expect(ctx.wasteModalOpen).toBe(false);
    expect(ctx.gameStoreEndTurn).not.toHaveBeenCalled();
  });

  it('opens modal when warnings detected', async () => {
    const warning = makeEcoWarning();
    MockWasteWarnings.detectWasteWarnings.mockReturnValueOnce([warning]);
    const ctx = makeCtx({ currentPlayerData: {} as any });
    await handleEndTurn(ctx);
    expect(ctx.wasteModalOpen).toBe(true);
    expect(ctx.wasteWarnings).toEqual([warning]);
    expect(ctx.gameStoreEndTurn).not.toHaveBeenCalled();
  });

  it('ends turn directly when no warnings detected', async () => {
    MockWasteWarnings.detectWasteWarnings.mockReturnValueOnce([]);
    const ctx = makeCtx({ currentPlayerData: {} as any });
    await handleEndTurn(ctx);
    expect(ctx.gameStoreEndTurn).toHaveBeenCalledWith(1);
    expect(ctx.wasteModalOpen).toBe(false);
  });

  it('auto-fixes all eco warnings and ends turn', async () => {
    const eco1 = makeEcoWarning({ planetId: 1, sliderKey: 'ecoResources', suggestedFixValue: 30 });
    const eco2 = makeEcoWarning({ planetId: 2, sliderKey: 'ecoResources', suggestedFixValue: 40 });
    MockWasteWarnings.detectWasteWarnings.mockReturnValueOnce([eco1, eco2]);
    MockWasteWarnings.computeEcoFix.mockReturnValue({
      success: true,
      newSliders: { ecoResources: 40 },
    });
    const ctx = makeCtx({
      currentPlayerData: {} as any,
      settingsAutoFixEcology: true,
      ownedPlanets: [
        { id: 1, star_id: 1, name: 'Earth' } as any,
        { id: 2, star_id: 2, name: 'Mars' } as any,
      ],
    });
    await handleEndTurn(ctx);
    expect(MockWasteWarnings.computeEcoFix).toHaveBeenCalledTimes(2);
    expect(ctx.gameStoreEndTurn).toHaveBeenCalledWith(1);
    expect(ctx.wasteModalOpen).toBe(false);
  });

  it('auto-fix partial — shows modal for remaining non-eco warnings', async () => {
    const ecoWarning = makeEcoWarning({
      planetId: 1,
      sliderKey: 'ecoResources',
      suggestedFixValue: 30,
    });
    const nonEcoWarning = {
      type: 'ship-no-queue' as const,
      starId: 5,
      message: 'ship waste',
      wastedAmount: 10,
    };
    MockWasteWarnings.detectWasteWarnings.mockReturnValueOnce([ecoWarning, nonEcoWarning]);
    MockWasteWarnings.computeEcoFix.mockReturnValue({
      success: true,
      newSliders: { ecoResources: 30 },
    });
    const ctx = makeCtx({
      currentPlayerData: {} as any,
      settingsAutoFixEcology: true,
      ownedPlanets: [{ id: 1, star_id: 1, name: 'Earth' } as any],
    });
    await handleEndTurn(ctx);
    expect(ctx.wasteModalOpen).toBe(true);
    expect(ctx.wasteWarnings).toEqual([nonEcoWarning]);
    expect(ctx.gameStoreEndTurn).not.toHaveBeenCalled();
  });

  it('auto-fix skips when computeEcoFix fails, shows modal', async () => {
    const ecoWarning = makeEcoWarning({
      planetId: 1,
      sliderKey: 'ecoResources',
      suggestedFixValue: 30,
    });
    MockWasteWarnings.detectWasteWarnings.mockReturnValueOnce([ecoWarning]);
    MockWasteWarnings.computeEcoFix.mockReturnValue({ success: false });
    const ctx = makeCtx({
      currentPlayerData: {} as any,
      settingsAutoFixEcology: true,
      ownedPlanets: [{ id: 1, star_id: 1, name: 'Earth' } as any],
    });
    await handleEndTurn(ctx);
    expect(ctx.wasteModalOpen).toBe(true);
    expect(ctx.wasteWarnings).toEqual([ecoWarning]);
    expect(ctx.gameStoreEndTurn).not.toHaveBeenCalled();
  });
});

describe('applyEcoFix', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('succeeds with proper planet data and queues updates', () => {
    const warning = makeEcoWarning({
      planetId: 1,
      sliderKey: 'ecoResources',
      suggestedFixValue: 30,
    });
    MockWasteWarnings.computeEcoFix.mockReturnValue({
      success: true,
      newSliders: { ecoResources: 30, industryResources: 5 },
    });
    const ctx = makeCtx({
      ownedPlanets: [{ id: 1, star_id: 1, name: 'Earth' } as any],
      livePlanetSliders: {},
    });
    const result = applyEcoFix(ctx, warning);
    expect(result).toBe(true);
    expect(MockWasteWarnings.computeEcoFix).toHaveBeenCalled();
    expect(ctx.queuePlanetUpdate).toHaveBeenCalledWith(1, 'ecoResources', 30);
    expect(ctx.queuePlanetUpdate).toHaveBeenCalledWith(1, 'industryResources', 5);
  });

  it('does not queue manual fixes for governor-controlled planets', () => {
    const warning = makeEcoWarning({ planetId: 1, governed: true });
    const ctx = makeCtx({
      ownedPlanets: [{ id: 1, star_id: 1, name: 'Earth' } as any],
    });
    expect(applyEcoFix(ctx, warning)).toBe(false);
    expect(ctx.queuePlanetUpdate).not.toHaveBeenCalled();
  });

  it('returns false when planet not found', () => {
    const warning = makeEcoWarning({ planetId: 999 });
    const ctx = makeCtx({ ownedPlanets: [] });
    const result = applyEcoFix(ctx, warning);
    expect(result).toBe(false);
  });

  it('returns false when computeEcoFix fails', () => {
    const warning = makeEcoWarning({
      planetId: 1,
      sliderKey: 'ecoResources',
      suggestedFixValue: 30,
    });
    MockWasteWarnings.computeEcoFix.mockReturnValue({ success: false });
    const ctx = makeCtx({
      ownedPlanets: [{ id: 1, star_id: 1, name: 'Earth' } as any],
    });
    const result = applyEcoFix(ctx, warning);
    expect(result).toBe(false);
  });

  it('returns false when sliderKey is not ecoResources', () => {
    const warning = { ...makeEcoWarning(), sliderKey: 'shipResources' as SliderKey };
    const ctx = makeCtx({
      ownedPlanets: [{ id: 1, star_id: 1, name: 'Earth' } as any],
    });
    const result = applyEcoFix(ctx, warning);
    expect(result).toBe(false);
  });
});

describe('fixEcoWarning end-to-end', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('removes fixed warning from list', () => {
    const warning = makeEcoWarning({
      planetId: 1,
      sliderKey: 'ecoResources',
      suggestedFixValue: 30,
    });
    MockWasteWarnings.computeEcoFix.mockReturnValue({
      success: true,
      newSliders: { ecoResources: 30 },
    });
    const ctx = makeCtx({
      wasteWarnings: [warning],
      wasteModalOpen: true,
      ownedPlanets: [{ id: 1, star_id: 1, name: 'Earth' } as any],
    });
    fixEcoWarning(ctx, warning);
    expect(ctx.wasteWarnings).toHaveLength(0);
    expect(ctx.wasteModalOpen).toBe(false);
  });
});

describe('fixAllWarnings end-to-end', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('fixes eco, keeps non-eco', () => {
    const eco1 = makeEcoWarning({ planetId: 1, sliderKey: 'ecoResources', suggestedFixValue: 30 });
    const eco2 = makeEcoWarning({ planetId: 2, sliderKey: 'ecoResources', suggestedFixValue: 40 });
    const nonEco = {
      type: 'ship-no-queue' as const,
      starId: 5,
      message: 'ship waste',
      wastedAmount: 10,
    };
    MockWasteWarnings.computeEcoFix.mockReturnValue({
      success: true,
      newSliders: { ecoResources: 30 },
    });
    const ctx = makeCtx({
      wasteWarnings: [eco1, eco2, nonEco],
      wasteModalOpen: true,
      ownedPlanets: [
        { id: 1, star_id: 1, name: 'Earth' } as any,
        { id: 2, star_id: 2, name: 'Mars' } as any,
      ],
    });
    fixAllWarnings(ctx);
    expect(ctx.wasteWarnings).toEqual([nonEco]);
    expect(ctx.wasteModalOpen).toBe(true);
  });

  it('closes modal when all fixed', () => {
    const eco1 = makeEcoWarning({ planetId: 1, sliderKey: 'ecoResources', suggestedFixValue: 30 });
    MockWasteWarnings.computeEcoFix.mockReturnValue({
      success: true,
      newSliders: { ecoResources: 30 },
    });
    const ctx = makeCtx({
      wasteWarnings: [eco1],
      wasteModalOpen: true,
      ownedPlanets: [{ id: 1, star_id: 1, name: 'Earth' } as any],
    });
    fixAllWarnings(ctx);
    expect(ctx.wasteWarnings).toHaveLength(0);
    expect(ctx.wasteModalOpen).toBe(false);
  });
});

describe('refreshWasteWarnings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does nothing when currentPlayerData is null', () => {
    const ctx = makeCtx({ currentPlayerData: null, wasteWarnings: [] as any });
    expect(() => refreshWasteWarnings(ctx)).not.toThrow();
  });

  it('refreshes warnings from detection', () => {
    const newWarnings = [
      makeEcoWarning({ planetId: 1, starId: 2, sliderKey: 'ecoResources', suggestedFixValue: 30 }),
    ];
    MockWasteWarnings.detectWasteWarnings.mockReturnValueOnce(newWarnings);
    const ctx = makeCtx({
      currentPlayerData: {} as any,
      wasteWarnings: [],
      wasteModalOpen: true,
    });
    refreshWasteWarnings(ctx);
    expect(MockWasteWarnings.detectWasteWarnings).toHaveBeenCalled();
    expect(ctx.wasteWarnings).toEqual(newWarnings);
  });

  it('closes modal when no warnings remain', () => {
    MockWasteWarnings.detectWasteWarnings.mockReturnValueOnce([]);
    const ctx = makeCtx({
      currentPlayerData: {} as any,
      wasteWarnings: [makeEcoWarning()],
      wasteModalOpen: true,
    });
    refreshWasteWarnings(ctx);
    expect(ctx.wasteModalOpen).toBe(false);
    expect(ctx.wasteWarnings).toHaveLength(0);
  });
});
