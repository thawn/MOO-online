import type {
  AiGameState,
  AllocateCreditsAction,
  BuildShipAction,
  MoveShipAction,
  ColonizeAction,
  LandColonistsAction,
  CreateShipDesignAction,
  TransferTroopsAction,
} from './types.js';
import { getCreateDesignActions } from './ship/designs.js';
import { getMovementActions, type MovementReservations } from './ship/movement.js';
import { getBuildActions } from './ship/build.js';
import { applyCreditPurchases } from './ship/creditBuy.js';
import { getColonizeActions, getLandColonistsActions } from './ship/colonization.js';
import { getCampaignTransferTroopActions } from './attackCampaignExecution.js';
import { DEFAULT_AI_CONFIG, type AiConfig } from './config.js';
import { resolvePlanningContext, type AiPlanningContext } from './planningContext.js';

export { getCreateDesignActions } from './ship/designs.js';
export { getMovementActions } from './ship/movement.js';
export { getBuildActions } from './ship/build.js';
export { applyCreditPurchases } from './ship/creditBuy.js';
export { getColonizeActions, getLandColonistsActions } from './ship/colonization.js';
export {
  scoreColonizePlanet,
  getColonizableTargets,
  scoreInvadePlanet,
  getInvasionTargets,
  getColonizablePlanetsAtStar,
} from './ship/targets.js';

/**
 * Generate all ship-related actions.
 */
export function getShipActions(
  input: AiGameState | AiPlanningContext,
  config: AiConfig = DEFAULT_AI_CONFIG
): (
  | BuildShipAction
  | AllocateCreditsAction
  | MoveShipAction
  | ColonizeAction
  | LandColonistsAction
  | CreateShipDesignAction
  | TransferTroopsAction
)[] {
  const context = resolvePlanningContext(input, config);
  const state = context.state;
  const actions: (
    | CreateShipDesignAction
    | BuildShipAction
    | AllocateCreditsAction
    | MoveShipAction
    | ColonizeAction
    | LandColonistsAction
    | TransferTroopsAction
  )[] = [];
  actions.push(...getCreateDesignActions(context, config));
  actions.push(...applyCreditPurchases(state, getBuildActions(context, config), config));
  const transferActions = getCampaignTransferTroopActions(context);
  actions.push(...transferActions);
  for (const transfer of transferActions) {
    for (const donorId of transfer.donorShipIds) context.inventory.recordShipConsumed(donorId);
  }
  const colonizeActions = getColonizeActions(state, config);
  actions.push(...colonizeActions);
  for (const colonize of colonizeActions) context.inventory.recordShipConsumed(colonize.shipId);
  const landActions = getLandColonistsActions(state);
  actions.push(...landActions);
  for (const land of landActions) {
    for (const shipId of land.shipIds) context.inventory.recordShipConsumed(shipId);
  }
  const reservedShipIds = new Set<number>(colonizeActions.map((a) => a.shipId));
  for (const action of transferActions) {
    reservedShipIds.add(action.targetShipId);
    for (const donorId of action.donorShipIds) reservedShipIds.add(donorId);
  }
  const reservations: MovementReservations = {
    shipIds: reservedShipIds,
    planetIds: new Set(colonizeActions.map((a) => a.planetId)),
  };
  actions.push(...getMovementActions(context, config, reservations));
  return actions;
}
