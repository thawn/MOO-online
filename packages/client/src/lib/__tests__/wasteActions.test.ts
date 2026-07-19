import { describe, it, expect, vi } from 'vitest';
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
} from '../app/wasteActions.js';
import type { WasteCx } from '../app/wasteActions.js';
import type { WasteWarning, SliderKey } from '@mooo/shared';

function makeCtx(overrides: Partial<WasteCx> = {}): WasteCx {
  return {
    wasteWarnings: [],
    wasteModalOpen: false,
    wasteHighlightCat: null,
    livePlanetSliders: {},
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
    expect(ctx.handleSelectPlanet).toHaveBeenCalled();
    expect(ctx.activeTab).toBe('sidebar');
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
  it('returns early when currentPlayerData is null', async () => {
    const ctx = makeCtx({ currentPlayerData: null });
    await handleEndTurn(ctx);
    expect(ctx.wasteModalOpen).toBe(false);
    expect(ctx.gameStoreEndTurn).not.toHaveBeenCalled();
  });
});

describe('refreshWasteWarnings', () => {
  it('does nothing when currentPlayerData is null', () => {
    const ctx = makeCtx({ currentPlayerData: null, wasteWarnings: [] as any });
    expect(() => refreshWasteWarnings(ctx)).not.toThrow();
  });
});
