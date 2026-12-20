import type {
  PlanetWithStats,
  Ship,
  DiplomaticState,
  PlayerPublic,
  ShipComponent,
  ShipDesign,
  Fleet,
  ShipMenuEntry,
  BattleReport,
} from '@mooo/shared';
import { computeShipAttack } from '@mooo/shared';
import { computeShipMenuEntries } from '../shipMenu.js';
import { api as gameApi } from '../../api/client.js';
import {
  buildTargetOptions,
  defaultTargetSelection,
  findProtectedTreaty,
  getVisibleOpponentOwnersAtStar,
  opponentName,
} from '../diplomacy.js';
import { requestTargetSelection } from '../confirmAction.js';
import {
  colonizePlanet,
  isTreatyConflictError,
  normalizeBattleTargetConflict,
  runGameAction,
} from '../actions.js';
import {
  clearShipMove,
  getActiveShipMove,
  getShipMoveIntent,
  startShipMove,
} from '../../stores/shipMoveState.js';

export interface MovementCtx {
  /* Reactive state (setter/getter access via object) */
  hoverDestStar: number | null;
  deploymentSourceStarId: number | null;
  changeAllForStarId: number | null;
  activeTab: 'map' | 'sidebar';
  shipPickerMenu: { ships: ShipMenuEntry[]; x: number; y: number } | null;
  interceptingShipId: number | null;
  interceptTargetShipId: number | null;
  loading: boolean;
  error: string;

  /* Store values */
  currentPlayerId: number;
  ownShips: Ship[];
  exploredPlanets: PlanetWithStats[];
  diplomaticStatesStore: DiplomaticState[];
  opponents: PlayerPublic[];
  gameConfig: {
    shipComponents: ShipComponent[];
    shipDesigns: ShipDesign[];
  };
  fleets: Fleet[];
  detectedShips: Ship[];
  currentPlayerData: {
    detection_range: number;
    ship_detection_range: number;
  } | null;

  /* Game store methods */
  gameStoreLoad: (playerId: number) => Promise<void>;

  /* API object – imported directly */

  /* Battle callback */
  onOpenBattle: (battle: BattleReport) => void;
}

/* ---- helpers (used by move, deploy, intercept) ---- */

interface TargetDialogOptions {
  title: string;
  message: string;
  ownerIds: number[];
  requireSelection?: boolean;
  confirmLabel?: string;
  emptySelectionLabel?: string;
}

function requestBattleTargets(
  ctx: MovementCtx,
  options: TargetDialogOptions
): Promise<number[] | null> {
  const targets = buildTargetOptions(ctx.diplomaticStatesStore, ctx.opponents, options.ownerIds);
  return requestTargetSelection({
    title: options.title,
    message: options.message,
    targets,
    defaultSelectedIds: defaultTargetSelection(targets),
    requireSelection: options.requireSelection,
    confirmLabel: options.confirmLabel,
    emptySelectionLabel: options.emptySelectionLabel,
  });
}

function getVisibleEnemyOwnersAtStar(ctx: MovementCtx, starId: number): number[] {
  return getVisibleOpponentOwnersAtStar(
    ctx.exploredPlanets,
    ctx.detectedShips,
    ctx.currentPlayerId,
    starId
  );
}

function hasArmedShipsInMove(ctx: MovementCtx, leadShipId: number): boolean {
  const componentConfigs = ctx.gameConfig.shipComponents;
  const ship = ctx.ownShips.find((s) => s.id === leadShipId);
  if (!ship) return false;
  const detachFromFleet = getShipMoveIntent(leadShipId)?.detachFromFleet ?? false;
  const shipsInMove =
    !detachFromFleet && ship.fleet_id != null
      ? ctx.ownShips.filter((s) => s.fleet_id === ship.fleet_id)
      : [ship];
  for (const s of shipsInMove) {
    if (s.design && computeShipAttack(s.design.components, componentConfigs) > 0) {
      return true;
    }
  }
  return false;
}

/* ---- movement ---- */

function handleMoveStart(ctx: MovementCtx, ship: Ship, detachFromFleet = false) {
  startShipMove(ship.id, detachFromFleet);
  ctx.activeTab = 'map';
  ctx.shipPickerMenu = null;
}

function handleMoveCancel(ctx: MovementCtx) {
  clearShipMove();
  ctx.hoverDestStar = null;
}

function handleHoverDestStar(ctx: MovementCtx, starId: number | null) {
  ctx.hoverDestStar = starId;
}

async function handleMoveToStar(ctx: MovementCtx, destStarId: number) {
  const activeMove = getActiveShipMove();
  if (!activeMove) return;
  const shipId = activeMove.shipId;
  const detachFromFleet = activeMove.detachFromFleet;
  const movingShip = ctx.ownShips.find((s) => s.id === shipId);
  const isRedirect = movingShip?.location_type === 'transit';

  let targetOwnerIds: number[] | undefined;
  if (hasArmedShipsInMove(ctx, shipId)) {
    const enemyOwners = getVisibleEnemyOwnersAtStar(ctx, destStarId);
    if (enemyOwners.length > 0) {
      const selected = await requestBattleTargets(ctx, {
        title: isRedirect ? 'Select redirect attack targets' : 'Select attack targets',
        message: isRedirect
          ? 'Choose which players your redirected fleet should attack at this star system. Unselected players will be left alone.'
          : 'Choose which players your fleet should attack at this star system. Unselected players will be left alone.',
        ownerIds: enemyOwners,
        emptySelectionLabel: isRedirect ? 'Redirect Without Attacking' : 'Move Without Attacking',
        confirmLabel: isRedirect ? 'Confirm Redirect Targets' : 'Confirm Attack Targets',
      });
      if (selected === null) return;
      targetOwnerIds = selected;
    }
  }

  clearShipMove();
  ctx.hoverDestStar = null;
  ctx.loading = true;
  ctx.error = '';
  try {
    while (true) {
      try {
        await gameApi.moveShip({
          currentPlayer: ctx.currentPlayerId,
          ship_id: shipId,
          dest_star_id: destStarId,
          ignore_treaty: false,
          ...(targetOwnerIds !== undefined ? { target_owner_ids: targetOwnerIds } : {}),
          ...(detachFromFleet ? { detach_from_fleet: true } : {}),
        });
        break;
      } catch (e) {
        if (!isTreatyConflictError(e)) throw e;
        const conflict = normalizeBattleTargetConflict(e.body.treaty_conflict);
        if (!conflict) throw e;
        const selected = await requestBattleTargets(ctx, {
          title: 'Select attack targets',
          message:
            'Choose which players your fleet should attack at this star system. Unselected players will be left alone.',
          ownerIds: conflict.present_owner_ids,
          emptySelectionLabel: 'Move Without Attacking',
          confirmLabel: 'Confirm Attack Targets',
        });
        if (selected === null) return;
        targetOwnerIds = selected;
      }
    }
    await ctx.gameStoreLoad(ctx.currentPlayerId);
  } catch (e) {
    ctx.error = e instanceof Error ? e.message : String(e);
  } finally {
    ctx.loading = false;
  }
}

/* ---- deployment ---- */

function handleDeploymentStart(ctx: MovementCtx, starId: number) {
  ctx.deploymentSourceStarId = starId;
  ctx.activeTab = 'map';
}

function handleChangeAllStart(ctx: MovementCtx, starId: number) {
  ctx.changeAllForStarId = starId;
  ctx.deploymentSourceStarId = starId;
  ctx.activeTab = 'map';
}

function handleDeploymentCancel(ctx: MovementCtx) {
  ctx.deploymentSourceStarId = null;
  ctx.changeAllForStarId = null;
  ctx.hoverDestStar = null;
}

async function requestDeploymentTargets(
  ctx: MovementCtx,
  destStarId: number
): Promise<{ ok: true; targetOwnerIds: number[] | undefined } | { ok: false }> {
  const enemyOwners = getVisibleEnemyOwnersAtStar(ctx, destStarId);
  if (enemyOwners.length === 0) return { ok: true, targetOwnerIds: undefined };
  const selected = await requestBattleTargets(ctx, {
    title: 'Select deployment attack targets',
    message:
      'Choose which players ships deployed to this star should attack; unselected players will be left alone.',
    ownerIds: enemyOwners,
    emptySelectionLabel: 'Deploy Without Attacking',
    confirmLabel: 'Confirm Deployment Targets',
  });
  if (selected === null) return { ok: false };
  return { ok: true, targetOwnerIds: selected };
}

async function handleDeployToStar(ctx: MovementCtx, destStarId: number | null) {
  if (ctx.deploymentSourceStarId == null) return;

  if (ctx.changeAllForStarId !== null) {
    if (destStarId == null) {
      ctx.changeAllForStarId = null;
      ctx.deploymentSourceStarId = null;
      return;
    }
    const fromStarId = ctx.changeAllForStarId;
    const selection = await requestDeploymentTargets(ctx, destStarId);
    if (!selection.ok) return;
    ctx.changeAllForStarId = null;
    ctx.deploymentSourceStarId = null;
    ctx.hoverDestStar = null;
    await runGameAction({
      call: () =>
        gameApi.changeAllDeploymentTargets({
          currentPlayer: ctx.currentPlayerId,
          fromStarId,
          targetStarId: destStarId,
          ...(selection.targetOwnerIds !== undefined
            ? { target_owner_ids: selection.targetOwnerIds }
            : {}),
        }),
      currentPlayer: () => ctx.currentPlayerId,
      status: ctx,
    });
    return;
  }

  if (destStarId == null) {
    const sourceStarId = ctx.deploymentSourceStarId;
    ctx.deploymentSourceStarId = null;
    ctx.hoverDestStar = null;
    await runGameAction({
      call: () =>
        gameApi.setDeploymentTarget({
          currentPlayer: ctx.currentPlayerId,
          star_id: sourceStarId,
          target_star_id: null,
        }),
      currentPlayer: () => ctx.currentPlayerId,
      status: ctx,
    });
    return;
  }

  const sourceStarId = ctx.deploymentSourceStarId;
  const selection = await requestDeploymentTargets(ctx, destStarId);
  if (!selection.ok) return;
  ctx.deploymentSourceStarId = null;
  ctx.hoverDestStar = null;
  await runGameAction({
    call: () =>
      gameApi.setDeploymentTarget({
        currentPlayer: ctx.currentPlayerId,
        star_id: sourceStarId,
        target_star_id: destStarId,
        ...(selection.targetOwnerIds !== undefined
          ? { target_owner_ids: selection.targetOwnerIds }
          : {}),
      }),
    currentPlayer: () => ctx.currentPlayerId,
    reloadGame: ctx.gameStoreLoad,
    status: ctx,
  });
}

/* ---- right-click ships ---- */

function handleRightClickShips(ctx: MovementCtx, ships: Ship[], clientX: number, clientY: number) {
  if (ships.length === 1) {
    handleMoveStart(ctx, ships[0]);
  } else if (ships.length > 1) {
    const menuEntries = computeShipMenuEntries(ships, ctx.fleets ?? [], ctx.gameConfig.shipDesigns);

    if (menuEntries.length === 1) {
      const entry = menuEntries[0];
      if (entry.isFleet && entry.fleetShips) {
        handleMoveStart(ctx, entry.fleetShips[0]);
      } else {
        const ship = ships.find((s) => s.id === entry.id);
        if (ship) handleMoveStart(ctx, ship);
      }
    } else if (menuEntries.length > 1) {
      ctx.shipPickerMenu = { ships: menuEntries, x: clientX, y: clientY };
    }
  }
}

/* ---- intercept ---- */

function handleInterceptStart(ctx: MovementCtx, shipId: number) {
  ctx.interceptingShipId = shipId;
  ctx.interceptTargetShipId = null;
}

async function executeIntercept(ctx: MovementCtx) {
  const interceptorId = ctx.interceptingShipId;
  const targetId = ctx.interceptTargetShipId;
  if (interceptorId == null || targetId == null) return;

  const targetShip = ctx.detectedShips.find((s) => s.id === targetId);
  let interceptIgnoreTreaty = false;
  if (targetShip) {
    const ownerId = targetShip.owner_id;
    ctx.interceptingShipId = null;
    ctx.interceptTargetShipId = null;
    const selected = await requestBattleTargets(ctx, {
      title: 'Confirm interception',
      message: `Attack ${targetShip.name} (${opponentName(ctx.opponents, ownerId)})?`,
      ownerIds: [ownerId],
      requireSelection: true,
      confirmLabel: 'Confirm Interception',
    });
    if (selected === null || !selected.includes(ownerId)) return;
    if (findProtectedTreaty(ctx.diplomaticStatesStore, ownerId)) interceptIgnoreTreaty = true;
  }

  if (ctx.loading) return;
  try {
    await runGameAction({
      call: () =>
        gameApi.intercept({
          currentPlayer: ctx.currentPlayerId,
          ship_id: interceptorId,
          target_ship_id: targetId,
          ignore_treaty: interceptIgnoreTreaty,
        }),
      currentPlayer: () => ctx.currentPlayerId,
      reloadGame: ctx.gameStoreLoad,
      status: ctx,
      onSuccess: (res) => {
        if (res.battle) ctx.onOpenBattle(res.battle);
      },
    });
  } finally {
    ctx.interceptingShipId = null;
    ctx.interceptTargetShipId = null;
  }
}

/* ---- colonize ---- */

async function handleColonize(ctx: MovementCtx, planetId: number, shipId: number) {
  await colonizePlanet(ctx, ctx.currentPlayerId, planetId, shipId, ctx.gameStoreLoad);
}

/* ---- export ---- */

export {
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
};
