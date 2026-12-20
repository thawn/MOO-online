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
import { buildTargetOptions, findProtectedTreaty, isAtWar, opponentName } from '../diplomacy.js';
import { requestConfirmation, requestTargetSelection } from '../confirmAction.js';
import { colonizePlanet, runGameAction } from '../actions.js';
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

function getEnemyOwnersAtStar(ctx: MovementCtx, starId: number): number[] {
  return [
    ...new Set(
      ctx.exploredPlanets
        .filter(
          (p) => p.star_id === starId && p.owner_id !== null && p.owner_id !== ctx.currentPlayerId
        )
        .map((p) => p.owner_id as number)
    ),
  ];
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
  let ignoreTreaty = false;
  let targetOwnerIds: number[] | undefined;
  if (hasArmedShipsInMove(ctx, activeMove.shipId)) {
    const enemyOwners = getEnemyOwnersAtStar(ctx, destStarId);
    if (enemyOwners.length >= 2) {
      const selected = await requestTargetSelection({
        title: 'Select attack targets',
        message:
          'This star system contains multiple players. Choose which players your fleet should attack; unselected players will be left alone.',
        targets: buildTargetOptions(ctx.diplomaticStatesStore, ctx.opponents, enemyOwners),
      });
      if (selected === null) return;
      targetOwnerIds = selected;
    } else {
      // Check for NAG+ treaty first
      const nagOwners = enemyOwners
        .map((oid) => ({ id: oid, protected: findProtectedTreaty(ctx.diplomaticStatesStore, oid) }))
        .filter((e) => e.protected);
      if (nagOwners.length > 0) {
        const oppNames = nagOwners.map((e) => opponentName(ctx.opponents, e.id)).join(', ');
        const confirmed = await requestConfirmation(
          `You have a Non-Aggression Pact with ${oppNames}. Moving armed ships into their star system will break the pact and initiate hostilities. Proceed?`
        );
        if (!confirmed) return;
        ignoreTreaty = true;
      } else {
        const atPeaceOwners = enemyOwners.filter((oid) => !isAtWar(ctx.diplomaticStatesStore, oid));
        if (atPeaceOwners.length > 0) {
          const oppNames = atPeaceOwners.map((oid) => opponentName(ctx.opponents, oid)).join(', ');
          const confirmed = await requestConfirmation(
            `You are not at war with ${oppNames}. Moving armed ships into this star system may trigger hostilities and damage diplomatic relations. Proceed?`
          );
          if (!confirmed) return;
        }
      }
    }
  }
  const shipId = activeMove.shipId;
  const detachFromFleet = activeMove.detachFromFleet;
  clearShipMove();
  ctx.hoverDestStar = null;
  await runGameAction({
    call: () =>
      gameApi.moveShip({
        currentPlayer: ctx.currentPlayerId,
        ship_id: shipId,
        dest_star_id: destStarId,
        ignore_treaty: ignoreTreaty,
        ...(targetOwnerIds !== undefined ? { target_owner_ids: targetOwnerIds } : {}),
        ...(detachFromFleet ? { detach_from_fleet: true } : {}),
      }),
    currentPlayer: () => ctx.currentPlayerId,
    reloadGame: ctx.gameStoreLoad,
    status: ctx,
  });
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

async function handleDeployToStar(ctx: MovementCtx, destStarId: number | null) {
  if (ctx.deploymentSourceStarId == null) return;

  if (ctx.changeAllForStarId !== null) {
    if (destStarId == null) {
      ctx.changeAllForStarId = null;
      ctx.deploymentSourceStarId = null;
      return;
    }
    const fromStarId = ctx.changeAllForStarId;
    ctx.changeAllForStarId = null;
    ctx.deploymentSourceStarId = null;
    ctx.hoverDestStar = null;
    await runGameAction({
      call: () =>
        gameApi.changeAllDeploymentTargets({
          currentPlayer: ctx.currentPlayerId,
          fromStarId,
          targetStarId: destStarId,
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
  ctx.deploymentSourceStarId = null;
  ctx.hoverDestStar = null;
  await runGameAction({
    call: () =>
      gameApi.setDeploymentTarget({
        currentPlayer: ctx.currentPlayerId,
        star_id: sourceStarId,
        target_star_id: destStarId,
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
  if (targetShip && findProtectedTreaty(ctx.diplomaticStatesStore, targetShip.owner_id)) {
    ctx.interceptingShipId = null;
    ctx.interceptTargetShipId = null;
    const confirmed = await requestConfirmation(
      `You have a Non-Aggression Pact with ${opponentName(ctx.opponents, targetShip.owner_id)}. Intercepting their ship will break the pact and initiate hostilities. Proceed?`
    );
    if (!confirmed) return;
    interceptIgnoreTreaty = true;
  } else if (targetShip && !isAtWar(ctx.diplomaticStatesStore, targetShip.owner_id)) {
    ctx.interceptingShipId = null;
    ctx.interceptTargetShipId = null;
    const confirmed = await requestConfirmation(
      `You are not at war with ${opponentName(ctx.opponents, targetShip.owner_id)}. Intercepting their ship will likely trigger hostilities and damage diplomatic relations. Proceed?`
    );
    if (!confirmed) return;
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
