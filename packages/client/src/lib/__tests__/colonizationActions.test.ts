import { describe, it, expect, vi, beforeEach } from 'vitest';
import { get } from 'svelte/store';
import {
  confirmPending,
  targetSelectionPending,
  type PendingTargetSelection,
  resolveTargetSelection,
} from '../confirmAction.js';
import { handleLandColonists, handleLandTroops } from '../app/colonizationActions.js';
import type { ColonizationCtx } from '../app/colonizationActions.js';
import type { LocationType, DiplomaticState, Ship, PlayerPublic } from '@mooo/shared';

const MockGameApi = {
  landColonists: vi.fn().mockResolvedValue({}),
  landTroops: vi.fn().mockResolvedValue({}),
};

vi.mock('../../api/client.js', () => ({
  get api() {
    return MockGameApi;
  },
}));

function makeShip(overrides: Partial<Ship> = {}): Ship {
  return {
    id: 1,
    owner_id: 1,
    design_id: 1,
    location_type: 'space' as LocationType,
    location_id: 10,
    is_retreating: false,
    is_stand_down: false,
    is_blockading: false,
    hp: 10,
    max_hp: 10,
    dispatched_this_turn: 0,
    fleet_id: null,
    name: 'Test Ship',
    dest_star_id: null,
    transit_progress: 0,
    origin_x: null,
    origin_y: null,
    ...overrides,
  };
}

function makeDipState(overrides: Partial<DiplomaticState> = {}): DiplomaticState {
  return {
    opponentId: 2,
    standing: 0,
    state: 'peace',
    techsShared: [],
    opponentTechIds: [],
    treaty: undefined,
    ...overrides,
  };
}

function makeOpponent(overrides: Partial<PlayerPublic> = {}): PlayerPublic {
  return {
    id: 2,
    name: 'Romulan',
    color: '#ff0000',
    species: 'Romulan',
    ...overrides,
  };
}

function makeCtx(overrides: Partial<ColonizationCtx> = {}): ColonizationCtx {
  return {
    landPodCounts: {},
    invadeCounts: {},
    loading: false,
    error: '',
    currentPlayerId: 1,
    ownedPlanets: [],
    exploredPlanets: [],
    colonyPodShipsAtStar: [],
    troopPodShipsNotOnSelectedPlanet: [],
    diplomaticStatesStore: [],
    opponents: [],
    gameStoreLoad: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function respondToTargets(
  selection: number[] | null,
  onPending?: (pending: PendingTargetSelection) => void
): Promise<void> {
  return new Promise<void>((resolve) => {
    const check = setInterval(() => {
      const pending = get(targetSelectionPending);
      if (pending) {
        clearInterval(check);
        onPending?.(pending);
        resolveTargetSelection(selection);
        resolve();
      }
    }, 5);
  });
}

describe('handleLandColonists', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns early when no colony pod ships', async () => {
    const ctx = makeCtx({ colonyPodShipsAtStar: [] });
    await handleLandColonists(ctx, 1);
    expect(MockGameApi.landColonists).not.toHaveBeenCalled();
    expect(ctx.loading).toBe(false);
  });

  it('lands colonists from pod ships', async () => {
    const ships = [makeShip({ id: 100 }), makeShip({ id: 101 })];
    const ctx = makeCtx({
      colonyPodShipsAtStar: ships,
      landPodCounts: { 1: 2 },
    });
    await handleLandColonists(ctx, 1);
    expect(MockGameApi.landColonists).toHaveBeenCalledWith({
      currentPlayer: 1,
      planet_id: 1,
      ship_ids: [100, 101],
    });
    expect(ctx.gameStoreLoad).toHaveBeenCalledWith(1);
  });

  it('defaults count to 1 when not specified', async () => {
    const ships = [makeShip({ id: 100 }), makeShip({ id: 101 })];
    const ctx = makeCtx({ colonyPodShipsAtStar: ships });
    await handleLandColonists(ctx, 1);
    expect(MockGameApi.landColonists).toHaveBeenCalledWith({
      currentPlayer: 1,
      planet_id: 1,
      ship_ids: [100],
    });
  });

  it('catches errors and sets ctx.error', async () => {
    MockGameApi.landColonists.mockRejectedValueOnce(new Error('network error'));
    const ctx = makeCtx({ colonyPodShipsAtStar: [makeShip({ id: 100 })] });
    await handleLandColonists(ctx, 1);
    expect(ctx.error).toBe('network error');
    expect(ctx.loading).toBe(false);
  });

  it('sets loading to true during API call', async () => {
    let loaded = false;
    MockGameApi.landColonists.mockImplementationOnce(async () => {
      expect(ctx.loading).toBe(true);
      loaded = true;
      return {};
    });
    const ctx = makeCtx({ colonyPodShipsAtStar: [makeShip({ id: 100 })] });
    await handleLandColonists(ctx, 1);
    expect(loaded).toBe(true);
  });
});

describe('handleLandTroops', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lands troops on an unowned/neutral planet without dialog', async () => {
    const ships = [makeShip({ id: 200 })];
    const ctx = makeCtx({
      troopPodShipsNotOnSelectedPlanet: ships,
      invadeCounts: { 99: 1 },
      exploredPlanets: [{ id: 99, owner_id: null, star_id: 5 } as any],
    });
    await handleLandTroops(ctx, 99);
    expect(MockGameApi.landTroops).toHaveBeenCalledWith({
      currentPlayer: 1,
      ship_ids: [200],
      dest_planet_id: 99,
      ignore_treaty: false,
    });
    expect(ctx.gameStoreLoad).toHaveBeenCalledWith(1);
  });

  it('prompts with live target dialog for a NAP+ planet, default unselected', async () => {
    const ships = [makeShip({ id: 200 })];
    const ctx = makeCtx({
      troopPodShipsNotOnSelectedPlanet: ships,
      invadeCounts: { 99: 1 },
      exploredPlanets: [{ id: 99, name: 'Romulus', owner_id: 2, star_id: 5 } as any],
      diplomaticStatesStore: [makeDipState({ treaty: 'non_aggression' })],
      opponents: [makeOpponent()],
    });

    let pendingSeen: PendingTargetSelection | undefined;
    const responder = respondToTargets([2], (pending) => {
      pendingSeen = pending;
    });
    await Promise.all([handleLandTroops(ctx, 99), responder]);

    expect(pendingSeen?.requireSelection).toBe(true);
    expect(pendingSeen?.defaultSelectedIds).toEqual([]);
    expect(pendingSeen?.targets[0].breaksTreaty).toBe(true);
    expect(pendingSeen?.targets[0].treatyLabel).toBe('Non-Aggression Pact');
    expect(MockGameApi.landTroops).toHaveBeenCalledWith({
      currentPlayer: 1,
      ship_ids: [200],
      dest_planet_id: 99,
      ignore_treaty: true,
    });
  });

  it('cancels when target selection is canceled', async () => {
    const ships = [makeShip({ id: 200 })];
    const ctx = makeCtx({
      troopPodShipsNotOnSelectedPlanet: ships,
      invadeCounts: { 99: 1 },
      exploredPlanets: [{ id: 99, owner_id: 2, star_id: 5 } as any],
      diplomaticStatesStore: [makeDipState({ treaty: 'non_aggression' })],
      opponents: [makeOpponent()],
    });
    await Promise.all([handleLandTroops(ctx, 99), respondToTargets(null)]);
    expect(MockGameApi.landTroops).not.toHaveBeenCalled();
  });

  it('prompts for not-at-war owner and defaults to selected', async () => {
    const ships = [makeShip({ id: 200 })];
    const ctx = makeCtx({
      troopPodShipsNotOnSelectedPlanet: ships,
      invadeCounts: { 99: 1 },
      exploredPlanets: [{ id: 99, owner_id: 2, star_id: 5 } as any],
      diplomaticStatesStore: [makeDipState({ treaty: undefined })],
      opponents: [makeOpponent({ name: 'Klingon' })],
    });

    let defaultSelected: number[] | undefined;
    const responder = respondToTargets([2], (pending) => {
      defaultSelected = pending.defaultSelectedIds;
    });
    await Promise.all([handleLandTroops(ctx, 99), responder]);

    expect(defaultSelected).toEqual([2]);
    expect(MockGameApi.landTroops).toHaveBeenCalledWith({
      currentPlayer: 1,
      ship_ids: [200],
      dest_planet_id: 99,
      ignore_treaty: false,
    });
  });

  it('prompts even when already at war', async () => {
    const ships = [makeShip({ id: 200 })];
    const ctx = makeCtx({
      troopPodShipsNotOnSelectedPlanet: ships,
      invadeCounts: { 99: 1 },
      exploredPlanets: [{ id: 99, owner_id: 2, star_id: 5 } as any],
      diplomaticStatesStore: [makeDipState({ state: 'war' })],
      opponents: [makeOpponent()],
    });
    await Promise.all([handleLandTroops(ctx, 99), respondToTargets([2])]);
    expect(MockGameApi.landTroops).toHaveBeenCalledWith({
      currentPlayer: 1,
      ship_ids: [200],
      dest_planet_id: 99,
      ignore_treaty: false,
    });
    expect(get(confirmPending)).toBe(null);
  });

  it('catches errors and sets ctx.error', async () => {
    MockGameApi.landTroops.mockRejectedValueOnce(new Error('no troops'));
    const ctx = makeCtx({
      troopPodShipsNotOnSelectedPlanet: [makeShip({ id: 200 })],
      invadeCounts: { 99: 1 },
      exploredPlanets: [{ id: 99, owner_id: 2, star_id: 5 } as any],
      diplomaticStatesStore: [makeDipState({ state: 'war' })],
      opponents: [makeOpponent()],
    });
    await Promise.all([handleLandTroops(ctx, 99), respondToTargets([2])]);
    expect(ctx.error).toBe('no troops');
    expect(ctx.loading).toBe(false);
  });

  it('uses fallback opponent name when not found', async () => {
    const ships = [makeShip({ id: 200 })];
    const ctx = makeCtx({
      troopPodShipsNotOnSelectedPlanet: ships,
      invadeCounts: { 99: 1 },
      exploredPlanets: [{ id: 99, name: 'Unknown', owner_id: 50, star_id: 5 } as any],
      diplomaticStatesStore: [makeDipState({ opponentId: 50, treaty: undefined })],
      opponents: [],
    });

    let label = '';
    const responder = respondToTargets(null, (pending) => {
      label = pending.targets[0].label;
    });
    await Promise.all([handleLandTroops(ctx, 99), responder]);
    expect(label).toContain('Player 50');
    expect(MockGameApi.landTroops).not.toHaveBeenCalled();
  });
});
