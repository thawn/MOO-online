import type {
  AiGameState,
  AllocateCreditsAction,
  BuildShipAction,
  MoveShipAction,
  ColonizeAction,
  LandColonistsAction,
  CreateShipDesignAction,
} from './types.js';
import { getCreateDesignActions } from './ship/designs.js';
import { getMovementActions, type MovementReservations } from './ship/movement.js';
import { getBuildActions } from './ship/build.js';
import { applyCreditPurchases } from './ship/creditBuy.js';
import { getColonizeActions, getLandColonistsActions } from './ship/colonization.js';
import { DEFAULT_AI_CONFIG, type AiConfig } from './config.js';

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
  state: AiGameState,
  config: AiConfig = DEFAULT_AI_CONFIG
): (
  | BuildShipAction
  | AllocateCreditsAction
  | MoveShipAction
  | ColonizeAction
  | LandColonistsAction
  | CreateShipDesignAction
)[] {
  const actions: (
    | CreateShipDesignAction
    | BuildShipAction
    | AllocateCreditsAction
    | MoveShipAction
    | ColonizeAction
    | LandColonistsAction
  )[] = [];
  actions.push(...getCreateDesignActions(state, config));
  actions.push(...applyCreditPurchases(state, getBuildActions(state, config), config));
  const colonizeActions = getColonizeActions(state, config);
  actions.push(...colonizeActions);
  actions.push(...getLandColonistsActions(state));
  const reservations: MovementReservations = {
    shipIds: new Set(colonizeActions.map((a) => a.shipId)),
    planetIds: new Set(colonizeActions.map((a) => a.planetId)),
  };
  actions.push(...getMovementActions(state, config, reservations));
  return actions;
}
