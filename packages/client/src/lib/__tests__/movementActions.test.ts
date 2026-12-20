import { describe, it, expect, vi, beforeEach } from 'vitest';
import { get } from 'svelte/store';
import {
  confirmPending,
  targetSelectionPending,
  type PendingTargetSelection,
  resolveTargetSelection,
} from '../confirmAction.js';
import {
  handleMoveStart,
  handleMoveCancel,
  handleHoverDestStar,
  handleMoveToStar,
  handleDeploymentStart,
  handleDeploymentCancel,
  handleChangeAllStart,
  handleDeployToStar,
  handleRightClickShips,
  handleInterceptStart,
  executeIntercept,
  handleColonize,
} from '../app/movementActions.js';
import type { MovementCtx } from '../app/movementActions.js';
import { clearShipMove, getActiveShipMove, startShipMove } from '../../stores/shipMoveState.js';
import type { DiplomaticState, Ship, ShipDesign, PlayerPublic } from '@mooo/shared';

const MockGameApi = {
  moveShip: vi.fn().mockResolvedValue({}),
  setDeploymentTarget: vi.fn().mockResolvedValue({}),
  changeAllDeploymentTargets: vi.fn().mockResolvedValue({}),
  intercept: vi.fn().mockResolvedValue({ battle: null }),
  colonize: vi.fn().mockResolvedValue({}),
};

vi.mock('../../api/client.js', () => ({
  get api() {
    return MockGameApi;
  },
}));

function makeShipDesign(overrides: Partial<ShipDesign> = {}): ShipDesign {
  return {
    id: 1,
    name: 'Scout',
    hull_size: 'tiny',
    components: [],
    owner_id: 1,
    ...overrides,
  };
}

function makeShip(overrides: Partial<Ship> = {}): Ship {
  return {
    id: 1,
    owner_id: 1,
    design_id: 1,
    location_type: 'star',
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
    design: undefined,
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

beforeEach(() => {
  clearShipMove();
});

function makeCtx(overrides: Partial<MovementCtx> = {}): MovementCtx {
  return {
    hoverDestStar: null,
    deploymentSourceStarId: null,
    changeAllForStarId: null,
    activeTab: 'map',
    shipPickerMenu: null,
    interceptingShipId: null,
    interceptTargetShipId: null,
    loading: false,
    error: '',
    currentPlayerId: 1,
    ownShips: [],
    exploredPlanets: [],
    diplomaticStatesStore: [],
    opponents: [],
    gameConfig: { shipComponents: [], shipDesigns: [] },
    fleets: [],
    detectedShips: [],
    currentPlayerData: { detection_range: 3, ship_detection_range: 3 },
    gameStoreLoad: vi.fn().mockResolvedValue(undefined),
    onOpenBattle: vi.fn(),
    ...overrides,
  };
}

/** Resolve the next target-selection dialog automatically. */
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

function conflictError(conflict: {
  target_star_id: number;
  present_owner_ids?: number[];
  protected_owner_ids?: number[];
  opponent_ids?: number[];
}): Error & { status: number; body: { message: string; treaty_conflict: unknown } } {
  return Object.assign(new Error('conflict'), {
    status: 409,
    body: { message: 'Choose targets', treaty_conflict: conflict },
  });
}

const armedConfig = {
  shipComponents: [{ name: 'weapon_x', effects: { attack: 10 } } as any],
  shipDesigns: [] as ShipDesign[],
};

describe('handleMoveStart', () => {
  it('records a move intent and switches to map tab', () => {
    const ctx = makeCtx({ activeTab: 'sidebar' });
    handleMoveStart(ctx, makeShip({ id: 42 }));
    expect(getActiveShipMove()).toEqual({ shipId: 42, detachFromFleet: false });
    expect(ctx.activeTab).toBe('map');
    expect(ctx.shipPickerMenu).toBe(null);
  });

  it('records detachFromFleet when starting an individual fleet-member move', () => {
    const ctx = makeCtx();
    handleMoveStart(ctx, makeShip({ id: 42 }), true);
    expect(getActiveShipMove()).toEqual({ shipId: 42, detachFromFleet: true });
  });
});

describe('handleMoveCancel', () => {
  it('clears move intent and hoverDestStar', () => {
    startShipMove(5, true);
    const ctx = makeCtx({ hoverDestStar: 10 });
    handleMoveCancel(ctx);
    expect(getActiveShipMove()).toBe(null);
    expect(ctx.hoverDestStar).toBe(null);
  });
});

describe('handleHoverDestStar', () => {
  it('sets hoverDestStar', () => {
    const ctx = makeCtx();
    handleHoverDestStar(ctx, 10);
    expect(ctx.hoverDestStar).toBe(10);
  });

  it('clears hoverDestStar when null', () => {
    const ctx = makeCtx({ hoverDestStar: 10 });
    handleHoverDestStar(ctx, null);
    expect(ctx.hoverDestStar).toBe(null);
  });
});

describe('handleMoveToStar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns early when no ship move is active', async () => {
    const ctx = makeCtx();
    await handleMoveToStar(ctx, 10);
    expect(MockGameApi.moveShip).not.toHaveBeenCalled();
  });

  it('moves unarmed ships without dialog', async () => {
    const design = makeShipDesign({ id: 1, components: ['sensor'] });
    const ship = makeShip({ id: 42, design });
    const ctx = makeCtx({
      ownShips: [ship],
      exploredPlanets: [{ id: 1, owner_id: 2, star_id: 10 } as any],
      diplomaticStatesStore: [makeDipState({ treaty: 'non_aggression' })],
    });
    startShipMove(42);
    await handleMoveToStar(ctx, 10);
    expect(MockGameApi.moveShip).toHaveBeenCalledWith({
      currentPlayer: 1,
      ship_id: 42,
      dest_star_id: 10,
      ignore_treaty: false,
    });
    expect(ctx.gameStoreLoad).toHaveBeenCalledWith(1);
    expect(getActiveShipMove()).toBe(null);
    expect(get(targetSelectionPending)).toBe(null);
  });

  it('clears move intent and hoverDestStar after move', async () => {
    const design = makeShipDesign({ components: [] });
    const ship = makeShip({ id: 42, design });
    const ctx = makeCtx({ hoverDestStar: 10, ownShips: [ship] });
    startShipMove(42);
    await handleMoveToStar(ctx, 10);
    expect(getActiveShipMove()).toBe(null);
    expect(ctx.hoverDestStar).toBe(null);
  });

  it('catches errors and sets ctx.error', async () => {
    MockGameApi.moveShip.mockRejectedValueOnce(new Error('routing fail'));
    const design = makeShipDesign({ components: [] });
    const ship = makeShip({ id: 42, design });
    const ctx = makeCtx({ ownShips: [ship] });
    startShipMove(42);
    await handleMoveToStar(ctx, 10);
    expect(ctx.error).toBe('routing fail');
    expect(ctx.loading).toBe(false);
  });

  it('opens target dialog for a single NAP+ partner, defaulting to unselected, and sends selection', async () => {
    const design = makeShipDesign({ components: ['weapon_x'] });
    const ship = makeShip({ id: 42, design });
    const ctx = makeCtx({
      ownShips: [ship],
      exploredPlanets: [{ id: 1, owner_id: 2, star_id: 10 } as any],
      diplomaticStatesStore: [makeDipState({ treaty: 'non_aggression' })],
      opponents: [makeOpponent()],
      gameConfig: armedConfig,
    });
    startShipMove(42);

    let defaultSelected: number[] | undefined;
    const responder = respondToTargets([2], (pending) => {
      defaultSelected = pending.defaultSelectedIds;
    });
    await Promise.all([handleMoveToStar(ctx, 10), responder]);

    expect(defaultSelected).toEqual([]);
    expect(MockGameApi.moveShip).toHaveBeenCalledWith({
      currentPlayer: 1,
      ship_id: 42,
      dest_star_id: 10,
      ignore_treaty: false,
      target_owner_ids: [2],
    });
  });

  it('cancels move when target selection is canceled', async () => {
    const design = makeShipDesign({ components: ['weapon_x'] });
    const ship = makeShip({ id: 42, design });
    const ctx = makeCtx({
      ownShips: [ship],
      exploredPlanets: [{ id: 1, owner_id: 2, star_id: 10 } as any],
      diplomaticStatesStore: [makeDipState({ treaty: 'non_aggression' })],
      opponents: [makeOpponent()],
      gameConfig: armedConfig,
    });
    startShipMove(42);
    await Promise.all([handleMoveToStar(ctx, 10), respondToTargets(null)]);
    expect(MockGameApi.moveShip).not.toHaveBeenCalled();
  });

  it('sends an explicit empty target list when the player chooses attack no one', async () => {
    const design = makeShipDesign({ components: ['weapon_x'] });
    const ship = makeShip({ id: 42, design });
    const ctx = makeCtx({
      ownShips: [ship],
      exploredPlanets: [{ id: 1, owner_id: 2, star_id: 10 } as any],
      diplomaticStatesStore: [makeDipState({ treaty: 'non_aggression' })],
      opponents: [makeOpponent()],
      gameConfig: armedConfig,
    });
    startShipMove(42);
    await Promise.all([handleMoveToStar(ctx, 10), respondToTargets([])]);
    expect(MockGameApi.moveShip).toHaveBeenCalledWith({
      currentPlayer: 1,
      ship_id: 42,
      dest_star_id: 10,
      ignore_treaty: false,
      target_owner_ids: [],
    });
  });

  it('retries with server-provided present owners after a 409 conflict', async () => {
    const design = makeShipDesign({ components: ['weapon_x'] });
    const ship = makeShip({ id: 42, design });
    const ctx = makeCtx({
      ownShips: [ship],
      exploredPlanets: [],
      diplomaticStatesStore: [makeDipState({ opponentId: 2, treaty: 'non_aggression' })],
      opponents: [makeOpponent()],
      gameConfig: armedConfig,
    });
    MockGameApi.moveShip.mockRejectedValueOnce(
      conflictError({ target_star_id: 10, present_owner_ids: [2], protected_owner_ids: [2] })
    );
    startShipMove(42);
    let seenTargets: number[] = [];
    const responder = respondToTargets([2], (pending) => {
      seenTargets = pending.targets.map((t) => t.id);
    });
    await Promise.all([handleMoveToStar(ctx, 10), responder]);
    expect(seenTargets).toEqual([2]);
    expect(MockGameApi.moveShip).toHaveBeenLastCalledWith({
      currentPlayer: 1,
      ship_id: 42,
      dest_star_id: 10,
      ignore_treaty: false,
      target_owner_ids: [2],
    });
    expect(ctx.gameStoreLoad).toHaveBeenCalledWith(1);
  });

  it('detects enemies from detected ships, not only planets', async () => {
    const design = makeShipDesign({ components: ['weapon_x'] });
    const ship = makeShip({ id: 42, design });
    const enemyShip = makeShip({ id: 99, owner_id: 2, location_type: 'star', location_id: 10 });
    const ctx = makeCtx({
      ownShips: [ship],
      detectedShips: [enemyShip],
      diplomaticStatesStore: [makeDipState({ treaty: 'non_aggression' })],
      opponents: [makeOpponent()],
      gameConfig: armedConfig,
    });
    startShipMove(42);
    await Promise.all([handleMoveToStar(ctx, 10), respondToTargets([])]);
    expect(MockGameApi.moveShip).toHaveBeenCalledWith(
      expect.objectContaining({ target_owner_ids: [] })
    );
  });

  it('uses redirect wording for ships in transit', async () => {
    const design = makeShipDesign({ components: ['weapon_x'] });
    const ship = makeShip({ id: 42, design, location_type: 'transit', dest_star_id: 11 });
    const ctx = makeCtx({
      ownShips: [ship],
      exploredPlanets: [{ id: 1, owner_id: 2, star_id: 10 } as any],
      diplomaticStatesStore: [makeDipState({ state: 'war' })],
      gameConfig: armedConfig,
    });
    startShipMove(42);
    let title = '';
    const responder = respondToTargets([2], (pending) => {
      title = pending.title;
    });
    await Promise.all([handleMoveToStar(ctx, 10), responder]);
    expect(title).toMatch(/redirect/i);
    expect(MockGameApi.moveShip).toHaveBeenCalled();
  });

  it('sends detach_from_fleet and clears intent when detaching an individual ship', async () => {
    const design = makeShipDesign({ components: [] });
    const ship = makeShip({ id: 42, design });
    const ctx = makeCtx({ ownShips: [ship] });
    startShipMove(42, true);
    await handleMoveToStar(ctx, 10);
    expect(MockGameApi.moveShip).toHaveBeenCalledWith({
      currentPlayer: 1,
      ship_id: 42,
      dest_star_id: 10,
      ignore_treaty: false,
      detach_from_fleet: true,
    });
    expect(getActiveShipMove()).toBe(null);
  });

  it('ignores armed fleet mates for treaty check when detaching individual ship', async () => {
    const armedDesign = makeShipDesign({ components: ['weapon_x'] });
    const unarmedDesign = makeShipDesign({ id: 2, components: [] });
    const target = makeShip({ id: 42, fleet_id: 7, design: unarmedDesign, design_id: 2 });
    const mate = makeShip({ id: 43, fleet_id: 7, design: armedDesign });

    const ctx = makeCtx({
      ownShips: [target, mate],
      exploredPlanets: [{ id: 1, owner_id: 2, star_id: 10 } as any],
      diplomaticStatesStore: [makeDipState({ treaty: 'non_aggression' })],
      opponents: [makeOpponent()],
      gameConfig: armedConfig,
    });
    startShipMove(42, true);
    await handleMoveToStar(ctx, 10);
    expect(MockGameApi.moveShip).toHaveBeenCalledWith({
      currentPlayer: 1,
      ship_id: 42,
      dest_star_id: 10,
      ignore_treaty: false,
      detach_from_fleet: true,
    });
    expect(get(targetSelectionPending)).toBe(null);
  });

  it('prompts for target selection in multi-owner systems and sends selected targets', async () => {
    const design = makeShipDesign({ components: ['weapon_x'] });
    const ship = makeShip({ id: 42, design });
    const ctx = makeCtx({
      ownShips: [ship],
      exploredPlanets: [
        { id: 1, owner_id: 2, star_id: 10 } as any,
        { id: 2, owner_id: 3, star_id: 10 } as any,
      ],
      diplomaticStatesStore: [
        makeDipState({ opponentId: 2, treaty: 'war' }),
        makeDipState({ opponentId: 3, treaty: 'non_aggression' }),
      ],
      opponents: [makeOpponent({ id: 2 }), makeOpponent({ id: 3, name: 'Klingon' })],
      gameConfig: armedConfig,
    });
    startShipMove(42);

    let seenTargets: number[] = [];
    let defaultSelected: number[] | undefined;
    const responder = respondToTargets([2], (pending) => {
      seenTargets = pending.targets.map((t) => t.id);
      defaultSelected = pending.defaultSelectedIds;
    });
    await Promise.all([handleMoveToStar(ctx, 10), responder]);

    expect(seenTargets).toEqual([2, 3]);
    expect(defaultSelected).toEqual([2]);
    expect(MockGameApi.moveShip).toHaveBeenCalledWith({
      currentPlayer: 1,
      ship_id: 42,
      dest_star_id: 10,
      ignore_treaty: false,
      target_owner_ids: [2],
    });
  });

  it('cancels multi-owner move when target selection is canceled', async () => {
    const design = makeShipDesign({ components: ['weapon_x'] });
    const ship = makeShip({ id: 42, design });
    const ctx = makeCtx({
      ownShips: [ship],
      exploredPlanets: [
        { id: 1, owner_id: 2, star_id: 10 } as any,
        { id: 2, owner_id: 3, star_id: 10 } as any,
      ],
      diplomaticStatesStore: [
        makeDipState({ opponentId: 2, treaty: 'war' }),
        makeDipState({ opponentId: 3, treaty: 'non_aggression' }),
      ],
      opponents: [makeOpponent({ id: 2 }), makeOpponent({ id: 3, name: 'Klingon' })],
      gameConfig: armedConfig,
    });
    startShipMove(42);
    await Promise.all([handleMoveToStar(ctx, 10), respondToTargets(null)]);
    expect(MockGameApi.moveShip).not.toHaveBeenCalled();
  });

  it('prompts for armed ships moving to an enemy at war', async () => {
    const design = makeShipDesign({ components: ['weapon_x'] });
    const ship = makeShip({ id: 42, design });
    const ctx = makeCtx({
      ownShips: [ship],
      exploredPlanets: [{ id: 1, owner_id: 2, star_id: 10 } as any],
      diplomaticStatesStore: [makeDipState({ state: 'war' })],
      gameConfig: armedConfig,
    });
    startShipMove(42);
    await Promise.all([handleMoveToStar(ctx, 10), respondToTargets([2])]);
    expect(MockGameApi.moveShip).toHaveBeenCalledWith({
      currentPlayer: 1,
      ship_id: 42,
      dest_star_id: 10,
      ignore_treaty: false,
      target_owner_ids: [2],
    });
    expect(get(confirmPending)).toBe(null);
  });
});

describe('handleDeploymentStart', () => {
  it('sets deploymentSourceStarId and switches to map', () => {
    const ctx = makeCtx({ activeTab: 'sidebar' });
    handleDeploymentStart(ctx, 5);
    expect(ctx.deploymentSourceStarId).toBe(5);
    expect(ctx.activeTab).toBe('map');
  });
});

describe('handleChangeAllStart', () => {
  it('sets changeAllForStarId and deploymentSourceStarId', () => {
    const ctx = makeCtx();
    handleChangeAllStart(ctx, 7);
    expect(ctx.changeAllForStarId).toBe(7);
    expect(ctx.deploymentSourceStarId).toBe(7);
    expect(ctx.activeTab).toBe('map');
  });
});

describe('handleDeploymentCancel', () => {
  it('clears deployment state', () => {
    const ctx = makeCtx({
      deploymentSourceStarId: 5,
      changeAllForStarId: 5,
      hoverDestStar: 10,
    });
    handleDeploymentCancel(ctx);
    expect(ctx.deploymentSourceStarId).toBe(null);
    expect(ctx.changeAllForStarId).toBe(null);
    expect(ctx.hoverDestStar).toBe(null);
  });
});

describe('handleDeployToStar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns early when deploymentSourceStarId is null', async () => {
    const ctx = makeCtx();
    await handleDeployToStar(ctx, 10);
    expect(MockGameApi.setDeploymentTarget).not.toHaveBeenCalled();
  });

  it('sets deployment target to an empty star without dialog', async () => {
    const ctx = makeCtx({ deploymentSourceStarId: 5 });
    await handleDeployToStar(ctx, 10);
    expect(MockGameApi.setDeploymentTarget).toHaveBeenCalledWith({
      currentPlayer: 1,
      star_id: 5,
      target_star_id: 10,
    });
    expect(ctx.gameStoreLoad).toHaveBeenCalledWith(1);
    expect(ctx.deploymentSourceStarId).toBe(null);
  });

  it('prompts for targets when opponents are present and sends selection', async () => {
    const ctx = makeCtx({
      deploymentSourceStarId: 5,
      exploredPlanets: [{ id: 1, owner_id: 2, star_id: 10 } as any],
      diplomaticStatesStore: [makeDipState({ treaty: 'non_aggression' })],
      opponents: [makeOpponent()],
    });
    let defaultSelected: number[] | undefined;
    const responder = respondToTargets([2], (pending) => {
      defaultSelected = pending.defaultSelectedIds;
    });
    await Promise.all([handleDeployToStar(ctx, 10), responder]);
    expect(defaultSelected).toEqual([]);
    expect(MockGameApi.setDeploymentTarget).toHaveBeenCalledWith({
      currentPlayer: 1,
      star_id: 5,
      target_star_id: 10,
      target_owner_ids: [2],
    });
  });

  it('keeps deployment mode when target selection is canceled', async () => {
    const ctx = makeCtx({
      deploymentSourceStarId: 5,
      exploredPlanets: [{ id: 1, owner_id: 2, star_id: 10 } as any],
      diplomaticStatesStore: [makeDipState({ state: 'war' })],
    });
    await Promise.all([handleDeployToStar(ctx, 10), respondToTargets(null)]);
    expect(MockGameApi.setDeploymentTarget).not.toHaveBeenCalled();
    expect(ctx.deploymentSourceStarId).toBe(5);
  });

  it('clears deployment target when destStarId is null', async () => {
    const ctx = makeCtx({ deploymentSourceStarId: 5 });
    await handleDeployToStar(ctx, null);
    expect(MockGameApi.setDeploymentTarget).toHaveBeenCalledWith({
      currentPlayer: 1,
      star_id: 5,
      target_star_id: null,
    });
    expect(ctx.deploymentSourceStarId).toBe(null);
  });

  it('changes all deployment targets when changeAllForStarId is set', async () => {
    const ctx = makeCtx({
      deploymentSourceStarId: 5,
      changeAllForStarId: 5,
    });
    await handleDeployToStar(ctx, 10);
    expect(MockGameApi.changeAllDeploymentTargets).toHaveBeenCalledWith({
      currentPlayer: 1,
      fromStarId: 5,
      targetStarId: 10,
    });
    expect(ctx.changeAllForStarId).toBe(null);
    expect(ctx.deploymentSourceStarId).toBe(null);
  });

  it.each([false, true])(
    'prompts for a protected deployment target and sends selection (change all: %s)',
    async (changeAll) => {
      const ctx = makeCtx({
        deploymentSourceStarId: 5,
        changeAllForStarId: changeAll ? 5 : null,
        exploredPlanets: [{ id: 1, owner_id: 2, star_id: 10 } as any],
        diplomaticStatesStore: [makeDipState({ treaty: 'non_aggression' })],
        opponents: [makeOpponent()],
      });
      await Promise.all([handleDeployToStar(ctx, 10), respondToTargets([2])]);
      expect(get(targetSelectionPending)).toBeNull();
      if (changeAll) {
        expect(MockGameApi.changeAllDeploymentTargets).toHaveBeenCalledWith({
          currentPlayer: 1,
          fromStarId: 5,
          targetStarId: 10,
          target_owner_ids: [2],
        });
      } else {
        expect(MockGameApi.setDeploymentTarget).toHaveBeenCalledWith({
          currentPlayer: 1,
          star_id: 5,
          target_star_id: 10,
          target_owner_ids: [2],
        });
      }
    }
  );

  it('clears changeAll when destStarId is null', async () => {
    const ctx = makeCtx({
      deploymentSourceStarId: 5,
      changeAllForStarId: 5,
    });
    await handleDeployToStar(ctx, null);
    expect(MockGameApi.changeAllDeploymentTargets).not.toHaveBeenCalled();
    expect(ctx.changeAllForStarId).toBe(null);
    expect(ctx.deploymentSourceStarId).toBe(null);
  });

  it('catches errors and sets ctx.error', async () => {
    MockGameApi.setDeploymentTarget.mockRejectedValueOnce(new Error('bad request'));
    const ctx = makeCtx({ deploymentSourceStarId: 5 });
    await handleDeployToStar(ctx, 10);
    expect(ctx.error).toBe('bad request');
    expect(ctx.loading).toBe(false);
  });
});

describe('handleRightClickShips', () => {
  it('starts move for single ship', () => {
    const ctx = makeCtx();
    handleRightClickShips(ctx, [makeShip({ id: 1 })], 100, 200);
    expect(getActiveShipMove()?.shipId).toBe(1);
  });

  it('shows picker menu for multiple ships', () => {
    const ctx = makeCtx();
    handleRightClickShips(ctx, [makeShip({ id: 1 }), makeShip({ id: 2 })], 100, 200);
    expect(ctx.shipPickerMenu).not.toBeNull();
    expect(ctx.shipPickerMenu!.x).toBe(100);
    expect(ctx.shipPickerMenu!.y).toBe(200);
  });

  it('handles empty ships array', () => {
    const ctx = makeCtx();
    handleRightClickShips(ctx, [], 100, 200);
    expect(getActiveShipMove()).toBe(null);
    expect(ctx.shipPickerMenu).toBe(null);
  });
});

describe('handleInterceptStart', () => {
  it('sets interceptingShipId and clears target', () => {
    const ctx = makeCtx({ interceptTargetShipId: 5 });
    handleInterceptStart(ctx, 99);
    expect(ctx.interceptingShipId).toBe(99);
    expect(ctx.interceptTargetShipId).toBe(null);
  });
});

describe('executeIntercept', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns early when interceptorId is null', async () => {
    const ctx = makeCtx({ interceptingShipId: null, interceptTargetShipId: 5 });
    await executeIntercept(ctx);
    expect(MockGameApi.intercept).not.toHaveBeenCalled();
  });

  it('returns early when targetId is null', async () => {
    const ctx = makeCtx({ interceptingShipId: 5, interceptTargetShipId: null });
    await executeIntercept(ctx);
    expect(MockGameApi.intercept).not.toHaveBeenCalled();
  });

  it('prompts with a required single-target dialog and executes intercept', async () => {
    const target = makeShip({ id: 99, owner_id: 2 });
    const ctx = makeCtx({
      interceptingShipId: 50,
      interceptTargetShipId: 99,
      detectedShips: [target],
      opponents: [makeOpponent()],
      diplomaticStatesStore: [makeDipState({ state: 'war' })],
    });
    let pendingSeen: PendingTargetSelection | undefined;
    const responder = respondToTargets([2], (pending) => {
      pendingSeen = pending;
    });
    await Promise.all([executeIntercept(ctx), responder]);
    expect(pendingSeen?.requireSelection).toBe(true);
    expect(pendingSeen?.defaultSelectedIds).toEqual([2]);
    expect(MockGameApi.intercept).toHaveBeenCalledWith({
      currentPlayer: 1,
      ship_id: 50,
      target_ship_id: 99,
      ignore_treaty: false,
    });
    expect(ctx.interceptingShipId).toBe(null);
    expect(ctx.interceptTargetShipId).toBe(null);
  });

  it('opens battle when intercept returns a battle', async () => {
    const target = makeShip({ id: 99, owner_id: 2 });
    const battle = { id: 1, winner_id: 1 } as any;
    MockGameApi.intercept.mockResolvedValueOnce({ battle });
    const ctx = makeCtx({
      interceptingShipId: 50,
      interceptTargetShipId: 99,
      detectedShips: [target],
      opponents: [makeOpponent()],
      diplomaticStatesStore: [makeDipState({ state: 'war' })],
    });
    await Promise.all([executeIntercept(ctx), respondToTargets([2])]);
    expect(ctx.onOpenBattle).toHaveBeenCalledWith(battle);
  });

  it('catches errors and sets ctx.error', async () => {
    MockGameApi.intercept.mockRejectedValueOnce(new Error('no intercept'));
    const ctx = makeCtx({
      interceptingShipId: 50,
      interceptTargetShipId: 99,
      detectedShips: [makeShip({ id: 99, owner_id: 2 })],
      opponents: [makeOpponent()],
      diplomaticStatesStore: [makeDipState({ state: 'war' })],
    });
    await Promise.all([executeIntercept(ctx), respondToTargets([2])]);
    expect(ctx.error).toBe('no intercept');
    expect(ctx.loading).toBe(false);
  });

  it('prompts for NAP+ target and sets ignore_treaty only when selected', async () => {
    const target = makeShip({ id: 99, owner_id: 2 });
    const ctx = makeCtx({
      interceptingShipId: 50,
      interceptTargetShipId: 99,
      detectedShips: [target],
      diplomaticStatesStore: [makeDipState({ treaty: 'non_aggression' })],
      opponents: [makeOpponent()],
    });

    let defaultSelected: number[] | undefined;
    const responder = respondToTargets([2], (pending) => {
      defaultSelected = pending.defaultSelectedIds;
    });
    await Promise.all([executeIntercept(ctx), responder]);
    expect(defaultSelected).toEqual([]);
    expect(MockGameApi.intercept).toHaveBeenCalledWith({
      currentPlayer: 1,
      ship_id: 50,
      target_ship_id: 99,
      ignore_treaty: true,
    });
  });

  it('cancels interception when no target is selected', async () => {
    const target = makeShip({ id: 99, owner_id: 2 });
    const ctx = makeCtx({
      interceptingShipId: 50,
      interceptTargetShipId: 99,
      detectedShips: [target],
      diplomaticStatesStore: [makeDipState({ treaty: 'non_aggression' })],
      opponents: [makeOpponent()],
    });
    await Promise.all([executeIntercept(ctx), respondToTargets(null)]);
    expect(MockGameApi.intercept).not.toHaveBeenCalled();
  });
});

describe('handleColonize', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('colonizes a planet with a colony ship', async () => {
    const ctx = makeCtx();
    await handleColonize(ctx, 1, 42);
    expect(MockGameApi.colonize).toHaveBeenCalledWith({
      currentPlayer: 1,
      ship_id: 42,
      planet_id: 1,
    });
    expect(ctx.gameStoreLoad).toHaveBeenCalledWith(1);
  });

  it('catches errors and sets ctx.error', async () => {
    MockGameApi.colonize.mockRejectedValueOnce(new Error('already owned'));
    const ctx = makeCtx();
    await handleColonize(ctx, 1, 42);
    expect(ctx.error).toBe('already owned');
    expect(ctx.loading).toBe(false);
  });
});
