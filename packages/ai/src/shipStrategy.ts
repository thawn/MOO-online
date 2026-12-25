import type {
  AiGameState,
  BuildShipAction,
  MoveShipAction,
  ColonizeAction,
  LandColonistsAction,
  CreateShipDesignAction,
} from './types.js';
import { getCreateDesignActions } from './ship/designs.js';
import { getMovementActions } from './ship/movement.js';
import { getBuildActions } from './ship/build.js';
import { getColonizeActions, getLandColonistsActions } from './ship/colonization.js';
import { DEFAULT_AI_CONFIG, type AiConfig } from './config.js';

export { getCreateDesignActions } from './ship/designs.js';
export { getMovementActions } from './ship/movement.js';
export { getBuildActions } from './ship/build.js';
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
  BuildShipAction | MoveShipAction | ColonizeAction | LandColonistsAction | CreateShipDesignAction
)[] {
  const actions: (
    CreateShipDesignAction | BuildShipAction | MoveShipAction | ColonizeAction | LandColonistsAction
  )[] = [];
  actions.push(...getCreateDesignActions(state, config));
  actions.push(...getBuildActions(state, config));
  actions.push(...getColonizeActions(state, config));
  actions.push(...getLandColonistsActions(state));
  actions.push(...getMovementActions(state, config));
  return actions;
}
