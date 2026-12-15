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
import { computeShipAttack, treatyAllowsCombat } from '@mooo/shared';
import { computeShipMenuEntries } from '../shipMenu.js';
import { api as gameApi } from '../../api/client.js';

export interface MovementCtx {
  /* Reactive state (setter/getter access via object) */
  movingShipId: number | null;
  hoverDestStar: number | null;
  deploymentSourceStarId: number | null;
  changeAllForStarId: number | null;
  activeTab: 'map' | 'sidebar';
  shipPickerMenu: { ships: ShipMenuEntry[]; x: number; y: number } | null;
  interceptingShipId: number | null;
  interceptTargetShipId: number | null;
  loading: boolean;
  error: string;
  confirmPending: { message: string; resolve: (confirmed: boolean) => void } | null;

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

function checkWarState(ctx: MovementCtx, opponentId: number): boolean {
  const ds = ctx.diplomaticStatesStore.find((d) => d.opponentId === opponentId);
  return ds?.state === 'war';
}

/**
 * Check if there's a NAG+ treaty (non_aggression, mutual_defense, alliance)
 * that prevents combat with the given opponent.
 */
function hasProtectedTreaty(ctx: MovementCtx, opponentId: number): { ds: DiplomaticState } | null {
  const ds = ctx.diplomaticStatesStore.find((d) => d.opponentId === opponentId);
  if (!ds || !ds.treaty) return null;
  if (!treatyAllowsCombat(ds.treaty)) return { ds };
  return null;
}

function opponentName(ctx: MovementCtx, opponentId: number): string {
  const opp = ctx.opponents.find((o) => o.id === opponentId);
  return opp ? opp.name : `Player ${opponentId}`;
}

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
  const shipsInMove =
    ship.fleet_id != null ? ctx.ownShips.filter((s) => s.fleet_id === ship.fleet_id) : [ship];
  for (const s of shipsInMove) {
    if (s.design && computeShipAttack(s.design.components, componentConfigs) > 0) {
      return true;
    }
  }
  return false;
}

function hasArmedShipsAtStar(ctx: MovementCtx, starId: number): boolean {
  const componentConfigs = ctx.gameConfig.shipComponents;
  const shipsAtStar = ctx.ownShips.filter(
    (s) => s.location_type === 'star' && s.location_id === starId
  );
  for (const s of shipsAtStar) {
    if (s.design && computeShipAttack(s.design.components, componentConfigs) > 0) {
      return true;
    }
  }
  return false;
}

/* ---- movement ---- */

function handleMoveStart(ctx: MovementCtx, ship: Ship) {
  ctx.movingShipId = ship.id;
  ctx.activeTab = 'map';
  ctx.shipPickerMenu = null;
}

function handleMoveCancel(ctx: MovementCtx) {
  ctx.movingShipId = null;
  ctx.hoverDestStar = null;
}

function handleHoverDestStar(ctx: MovementCtx, starId: number | null) {
  ctx.hoverDestStar = starId;
}

async function handleMoveToStar(ctx: MovementCtx, destStarId: number) {
  if (ctx.movingShipId == null) return;
  let ignoreTreaty = false;
  if (hasArmedShipsInMove(ctx, ctx.movingShipId)) {
    const enemyOwners = getEnemyOwnersAtStar(ctx, destStarId);
    // Check for NAG+ treaty first
    const nagOwners = enemyOwners
      .map((oid) => ({ id: oid, protected: hasProtectedTreaty(ctx, oid) }))
      .filter((e) => e.protected);
    if (nagOwners.length > 0) {
      const oppNames = nagOwners.map((e) => opponentName(ctx, e.id)).join(', ');
      const confirmed = await new Promise<boolean>((resolve) => {
        ctx.confirmPending = {
          message: `You have a Non-Aggression Pact with ${oppNames}. Moving armed ships into their star system will break the pact and initiate hostilities. Proceed?`,
          resolve,
        };
      });
      if (!confirmed) return;
      ignoreTreaty = true;
    } else {
      const atPeaceOwners = enemyOwners.filter((oid) => !checkWarState(ctx, oid));
      if (atPeaceOwners.length > 0) {
        const oppNames = atPeaceOwners.map((oid) => opponentName(ctx, oid)).join(', ');
        const confirmed = await new Promise<boolean>((resolve) => {
          ctx.confirmPending = {
            message: `You are not at war with ${oppNames}. Moving armed ships into this star system may trigger hostilities and damage diplomatic relations. Proceed?`,
            resolve,
          };
        });
        if (!confirmed) return;
      }
    }
  }
  const shipId = ctx.movingShipId;
  ctx.movingShipId = null;
  ctx.hoverDestStar = null;
  ctx.loading = true;
  ctx.error = '';
  try {
    await gameApi.moveShip({
      currentPlayer: ctx.currentPlayerId,
      ship_id: shipId,
      dest_star_id: destStarId,
      ignore_treaty: ignoreTreaty,
    });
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

async function handleDeployToStar(ctx: MovementCtx, destStarId: number | null) {
  if (ctx.deploymentSourceStarId == null) return;

  if (ctx.changeAllForStarId !== null) {
    if (destStarId == null) {
      ctx.changeAllForStarId = null;
      ctx.deploymentSourceStarId = null;
      return;
    }
    const fromStarId2 = ctx.changeAllForStarId;
    let changeAllIgnoreTreaty = false;
    if (hasArmedShipsAtStar(ctx, fromStarId2)) {
      const enemyOwners = getEnemyOwnersAtStar(ctx, destStarId);
      const nagOwners = enemyOwners
        .map((oid) => ({ id: oid, protected: hasProtectedTreaty(ctx, oid) }))
        .filter((e) => e.protected);
      if (nagOwners.length > 0) {
        const oppNames = nagOwners.map((e) => opponentName(ctx, e.id)).join(', ');
        const confirmed = await new Promise<boolean>((resolve) => {
          ctx.confirmPending = {
            message: `You have a Non-Aggression Pact with ${oppNames}. Deploying to their star system will break the pact. Proceed?`,
            resolve,
          };
        });
        if (!confirmed) return;
        changeAllIgnoreTreaty = true;
      } else {
        const atPeaceOwners = enemyOwners.filter((oid) => !checkWarState(ctx, oid));
        if (atPeaceOwners.length > 0) {
          const oppNames = atPeaceOwners.map((oid) => opponentName(ctx, oid)).join(', ');
          const confirmed = await new Promise<boolean>((resolve) => {
            ctx.confirmPending = {
              message: `You are not at war with ${oppNames}. Setting deployment targets in this star system may trigger hostilities and damage diplomatic relations. Proceed?`,
              resolve,
            };
          });
          if (!confirmed) return;
        }
      }
    }
    const fromStarId = ctx.changeAllForStarId;
    ctx.changeAllForStarId = null;
    ctx.deploymentSourceStarId = null;
    ctx.hoverDestStar = null;
    ctx.loading = true;
    ctx.error = '';
    try {
      await gameApi.changeAllDeploymentTargets({
        currentPlayer: ctx.currentPlayerId,
        fromStarId,
        targetStarId: destStarId,
        ignore_treaty: changeAllIgnoreTreaty,
      });
      await ctx.gameStoreLoad(ctx.currentPlayerId);
    } catch (e) {
      ctx.error = e instanceof Error ? e.message : String(e);
    } finally {
      ctx.loading = false;
    }
    return;
  }

  if (destStarId == null) {
    const sourceStarId = ctx.deploymentSourceStarId;
    ctx.deploymentSourceStarId = null;
    ctx.hoverDestStar = null;
    ctx.loading = true;
    ctx.error = '';
    try {
      await gameApi.setDeploymentTarget({
        currentPlayer: ctx.currentPlayerId,
        star_id: sourceStarId,
        target_star_id: null,
      });
      await ctx.gameStoreLoad(ctx.currentPlayerId);
    } catch (e) {
      ctx.error = e instanceof Error ? e.message : String(e);
    } finally {
      ctx.loading = false;
    }
    return;
  }

  const sourceStarId2 = ctx.deploymentSourceStarId;
  let deployIgnoreTreaty = false;
  if (hasArmedShipsAtStar(ctx, sourceStarId2)) {
    const enemyOwners = getEnemyOwnersAtStar(ctx, destStarId!);
    const nagOwners = enemyOwners
      .map((oid) => ({ id: oid, protected: hasProtectedTreaty(ctx, oid) }))
      .filter((e) => e.protected);
    if (nagOwners.length > 0) {
      const oppNames = nagOwners.map((e) => opponentName(ctx, e.id)).join(', ');
      const confirmed = await new Promise<boolean>((resolve) => {
        ctx.confirmPending = {
          message: `You have a Non-Aggression Pact with ${oppNames}. Deploying to their star system will break the pact. Proceed?`,
          resolve,
        };
      });
      if (!confirmed) return;
      deployIgnoreTreaty = true;
    } else {
      const atPeaceOwners = enemyOwners.filter((oid) => !checkWarState(ctx, oid));
      if (atPeaceOwners.length > 0) {
        const oppNames = atPeaceOwners.map((oid) => opponentName(ctx, oid)).join(', ');
        const confirmed = await new Promise<boolean>((resolve) => {
          ctx.confirmPending = {
            message: `You are not at war with ${oppNames}. Deploying armed ships to this star system may trigger hostilities and damage diplomatic relations. Proceed?`,
            resolve,
          };
        });
        if (!confirmed) return;
      }
    }
  }
  const sourceStarId = ctx.deploymentSourceStarId;
  ctx.deploymentSourceStarId = null;
  ctx.hoverDestStar = null;
  ctx.loading = true;
  ctx.error = '';
  try {
    await gameApi.setDeploymentTarget({
      currentPlayer: ctx.currentPlayerId,
      star_id: sourceStarId,
      target_star_id: destStarId,
      ignore_treaty: deployIgnoreTreaty,
    });
    await ctx.gameStoreLoad(ctx.currentPlayerId);
  } catch (e) {
    ctx.error = e instanceof Error ? e.message : String(e);
  } finally {
    ctx.loading = false;
  }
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
  if (targetShip && hasProtectedTreaty(ctx, targetShip.owner_id)) {
    ctx.interceptingShipId = null;
    ctx.interceptTargetShipId = null;
    const confirmed = await new Promise<boolean>((resolve) => {
      ctx.confirmPending = {
        message: `You have a Non-Aggression Pact with ${opponentName(ctx, targetShip.owner_id)}. Intercepting their ship will break the pact and initiate hostilities. Proceed?`,
        resolve,
      };
    });
    if (!confirmed) return;
    interceptIgnoreTreaty = true;
  } else if (targetShip && !checkWarState(ctx, targetShip.owner_id)) {
    ctx.interceptingShipId = null;
    ctx.interceptTargetShipId = null;
    const confirmed = await new Promise<boolean>((resolve) => {
      ctx.confirmPending = {
        message: `You are not at war with ${opponentName(ctx, targetShip.owner_id)}. Intercepting their ship will likely trigger hostilities and damage diplomatic relations. Proceed?`,
        resolve,
      };
    });
    if (!confirmed) return;
  }

  if (ctx.loading) return;
  ctx.loading = true;
  try {
    const res = await gameApi.intercept({
      currentPlayer: ctx.currentPlayerId,
      ship_id: interceptorId,
      target_ship_id: targetId,
      ignore_treaty: interceptIgnoreTreaty,
    });
    await ctx.gameStoreLoad(ctx.currentPlayerId);
    if (res.battle) {
      ctx.onOpenBattle(res.battle);
    }
  } catch (e) {
    ctx.error = (e as Error).message;
  } finally {
    ctx.interceptingShipId = null;
    ctx.interceptTargetShipId = null;
    ctx.loading = false;
  }
}

/* ---- colonize ---- */

async function handleColonize(ctx: MovementCtx, planetId: number, shipId: number) {
  ctx.loading = true;
  ctx.error = '';
  try {
    await gameApi.colonize({
      currentPlayer: ctx.currentPlayerId,
      ship_id: shipId,
      planet_id: planetId,
    });
    await ctx.gameStoreLoad(ctx.currentPlayerId);
  } catch (e) {
    ctx.error = e instanceof Error ? e.message : String(e);
  } finally {
    ctx.loading = false;
  }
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
