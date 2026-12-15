import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  saveSidebarScroll,
  restoreSidebarScroll,
  onSidebarScroll,
  handleSelectStar,
  handleSelectPlanet,
  selectHomeworld,
  setSystemFocus,
  setEmpireFocus,
} from '../app/navActions.js';
import type { NavCtx } from '../app/navActions.js';

const MockGameApi = {
  storeUserInput: vi.fn().mockResolvedValue({}),
};

vi.mock('../../api/client.js', () => ({
  get api() {
    return MockGameApi;
  },
}));

vi.mock('svelte', () => ({
  tick: () => Promise.resolve(),
}));

function setupLocalStorage() {
  const store = new Map();
  const mock = {
    getItem: vi.fn((key: string) => (store.has(key) ? store.get(key) : null)),
    setItem: vi.fn((key: string, val: string) => store.set(key, val)),
    removeItem: vi.fn((key: string) => store.delete(key)),
    clear: vi.fn(() => store.clear()),
    get length() {
      return store.size;
    },
  };
  Object.defineProperty(globalThis, 'localStorage', {
    value: mock,
    writable: true,
    configurable: true,
  });
  return mock;
}

function makeEl() {
  return document.createElement('div');
}

function makeCtx(overrides: Partial<NavCtx> = {}): NavCtx {
  return {
    selectedStar: null,
    selectedPlanetId: null,
    sidebarEl: null,
    systemFocusSaving: false,
    empireFocusSaving: false,
    deploymentSourceStarId: null,
    changeAllForStarId: null,
    currentPlayerId: 1,
    currentPlayerData: {
      id: 1,
      name: 'TestPlayer',
      empire_focus: 'balance',
      species: 'Human',
      status: 'alive',
      detection_range: 3,
      ship_detection_range: 3,
      homeworld_name: 'Earth',
      research_points: 0,
      credits: 100,
      color: '#ff0000',
      colonizable_env: ['terran'],
      terraform_level: 0,
    } as any,
    ownedPlanets: [],
    exploredPlanets: [],
    gameStoreLoad: vi.fn().mockResolvedValue(undefined),
    selectPlanet: vi.fn(),
    getSelectedPlanetForStar: vi.fn().mockReturnValue(null),
    sidebarScrollKeyPrefix: 'scroll_',
    ...overrides,
  };
}

describe('saveSidebarScroll', () => {
  it('saves scroll position to localStorage', () => {
    setupLocalStorage();
    const el = makeEl();
    const ctx = makeCtx({ selectedStar: 5, sidebarEl: el });
    saveSidebarScroll(ctx);
    expect(localStorage.getItem('scroll_5')).toBe('0');
  });

  it('does nothing when selectedStar is null', () => {
    setupLocalStorage();
    const ctx = makeCtx({ selectedStar: null, sidebarEl: makeEl() });
    saveSidebarScroll(ctx);
    expect(localStorage.length).toBe(0);
  });

  it('does nothing when sidebarEl is null', () => {
    setupLocalStorage();
    const ctx = makeCtx({ selectedStar: 5, sidebarEl: null });
    saveSidebarScroll(ctx);
    expect(localStorage.length).toBe(0);
  });
});

describe('onSidebarScroll', () => {
  it('calls saveSidebarScroll', () => {
    setupLocalStorage();
    const el = makeEl();
    const ctx = makeCtx({ selectedStar: 5, sidebarEl: el });
    onSidebarScroll(ctx);
    expect(localStorage.getItem('scroll_5')).toBe('0');
  });
});

describe('restoreSidebarScroll', () => {
  it('restores scroll from localStorage', async () => {
    const store = setupLocalStorage();
    store.setItem('scroll_5', '100');
    const el = makeEl();
    const ctx = makeCtx({ selectedStar: 5, sidebarEl: el });
    await restoreSidebarScroll(ctx);
    expect(el.scrollTop).toBe(100);
  });

  it('defaults to 0 when no saved value', async () => {
    setupLocalStorage();
    const el = makeEl();
    const ctx = makeCtx({ selectedStar: 5, sidebarEl: el });
    await restoreSidebarScroll(ctx);
    expect(el.scrollTop).toBe(0);
  });
});

describe('handleSelectStar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sets selected star and remembered planet', async () => {
    const p = { id: 1, star_id: 5, name: 'Earth' } as any;
    const ctx = makeCtx({
      ownedPlanets: [p],
      exploredPlanets: [],
      getSelectedPlanetForStar: vi.fn().mockReturnValue(1),
    });
    await handleSelectStar(ctx, 5);
    expect(ctx.selectedStar).toBe(5);
    expect(ctx.selectedPlanetId).toBe(1);
  });

  it('selects first planet when none remembered', async () => {
    const p = { id: 1, star_id: 5, name: 'Earth' } as any;
    const ctx = makeCtx({
      ownedPlanets: [p],
      exploredPlanets: [],
      getSelectedPlanetForStar: vi.fn().mockReturnValue(null),
    });
    await handleSelectStar(ctx, 5);
    expect(ctx.selectedStar).toBe(5);
    expect(ctx.selectedPlanetId).toBe(1);
  });

  it('clears deploymentSourceStarId when switching stars', async () => {
    const ctx = makeCtx({
      deploymentSourceStarId: 5,
      ownedPlanets: [],
      exploredPlanets: [],
    });
    await handleSelectStar(ctx, 10);
    expect(ctx.deploymentSourceStarId).toBe(null);
  });

  it('keeps deploymentSourceStarId when same star', async () => {
    const ctx = makeCtx({
      deploymentSourceStarId: 5,
      ownedPlanets: [],
      exploredPlanets: [],
    });
    await handleSelectStar(ctx, 5);
    expect(ctx.deploymentSourceStarId).toBe(5);
  });

  it('clears changeAllForStarId when switching stars', async () => {
    const ctx = makeCtx({
      changeAllForStarId: 5,
      ownedPlanets: [],
      exploredPlanets: [],
    });
    await handleSelectStar(ctx, 10);
    expect(ctx.changeAllForStarId).toBe(null);
  });

  it('handles no planets in star', async () => {
    const ctx = makeCtx({
      ownedPlanets: [],
      exploredPlanets: [],
    });
    await handleSelectStar(ctx, 5);
    expect(ctx.selectedStar).toBe(5);
    expect(ctx.selectedPlanetId).toBe(null);
  });
});

describe('handleSelectPlanet', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sets selected planet ID', async () => {
    const planet = { id: 10, star_id: 5, name: 'Mars' } as any;
    const ctx = makeCtx({ selectedStar: 5 });
    await handleSelectPlanet(ctx, planet);
    expect(ctx.selectedPlanetId).toBe(10);
  });

  it('calls selectPlanet when star is selected', async () => {
    const planet = { id: 10, star_id: 5, name: 'Mars' } as any;
    const ctx = makeCtx({ selectedStar: 5 });
    await handleSelectPlanet(ctx, planet);
    expect(ctx.selectPlanet).toHaveBeenCalledWith(5, 10);
  });

  it('skips selectPlanet when no star selected', async () => {
    const planet = { id: 10, star_id: 5, name: 'Mars' } as any;
    const ctx = makeCtx({ selectedStar: null });
    await handleSelectPlanet(ctx, planet);
    expect(ctx.selectPlanet).not.toHaveBeenCalled();
  });
});

describe('selectHomeworld', () => {
  it('selects star of homeworld', () => {
    const hw = { id: 1, star_id: 100, name: 'Earth' } as any;
    const ctx = makeCtx({
      ownedPlanets: [hw],
      selectedStar: 5,
    });
    selectHomeworld(ctx);
    expect(ctx.selectedStar).toBe(100);
  });

  it('does nothing when already on homeworld star', () => {
    const hw = { id: 1, star_id: 5, name: 'Earth' } as any;
    const ctx = makeCtx({
      ownedPlanets: [hw],
      selectedStar: 5,
    });
    selectHomeworld(ctx);
    expect(ctx.selectedStar).toBe(5);
  });
});

describe('setSystemFocus', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('saves system focus via API', async () => {
    const ctx = makeCtx();
    await setSystemFocus(ctx, 5, 'military');
    expect(MockGameApi.storeUserInput).toHaveBeenCalledWith({
      currentPlayer: 1,
      stars: { 5: { system_focus: 'military' } },
    });
    expect(ctx.gameStoreLoad).toHaveBeenCalledWith(1);
  });

  it('returns early when already saving', async () => {
    const ctx = makeCtx({ systemFocusSaving: true });
    await setSystemFocus(ctx, 5, 'military');
    expect(MockGameApi.storeUserInput).not.toHaveBeenCalled();
  });

  it('clears saving flag on error', async () => {
    MockGameApi.storeUserInput.mockRejectedValueOnce(new Error('fail'));
    const ctx = makeCtx();
    await expect(setSystemFocus(ctx, 5, 'military')).rejects.toThrow('fail');
    expect(ctx.systemFocusSaving).toBe(false);
  });

  it('clears saving flag on success', async () => {
    const ctx = makeCtx();
    await setSystemFocus(ctx, 5, null);
    expect(ctx.systemFocusSaving).toBe(false);
  });
});

describe('setEmpireFocus', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('saves empire focus via API', async () => {
    const ctx = makeCtx();
    await setEmpireFocus(ctx, 'industry');
    expect(MockGameApi.storeUserInput).toHaveBeenCalledWith({
      currentPlayer: 1,
      players: { 1: { empire_focus: 'industry' } },
    });
    expect(ctx.gameStoreLoad).toHaveBeenCalledWith(1);
  });

  it('returns early when currentPlayerData is null', async () => {
    const ctx = makeCtx({ currentPlayerData: null });
    await setEmpireFocus(ctx, 'industry');
    expect(MockGameApi.storeUserInput).not.toHaveBeenCalled();
  });

  it('returns early when already saving', async () => {
    const ctx = makeCtx({ empireFocusSaving: true });
    await setEmpireFocus(ctx, 'industry');
    expect(MockGameApi.storeUserInput).not.toHaveBeenCalled();
  });

  it('silently handles errors', async () => {
    MockGameApi.storeUserInput.mockRejectedValueOnce(new Error('fail'));
    const ctx = makeCtx();
    await expect(setEmpireFocus(ctx, 'industry')).resolves.toBeUndefined();
    expect(ctx.empireFocusSaving).toBe(false);
  });
});
