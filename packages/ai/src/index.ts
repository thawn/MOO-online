import type { AiGameState, AiAction } from './types.js';
import { getPlanetSliderActions } from './planetStrategy.js';
import { getResearchActions } from './researchStrategy.js';
import { getShipActions } from './shipStrategy.js';
import { getDiplomacyActions } from './diplomacyStrategy.js';

/**
 * Run a complete AI turn for a player.
 * Analyzes game state and returns a list of actions to take.
 */
export function runAITurn(state: AiGameState): AiAction[] {
  const actions: AiAction[] = [];

  // Planet slider adjustments
  actions.push(...getPlanetSliderActions(state));

  // Research decisions
  actions.push(...getResearchActions(state));

  // Ship management (designs, build, move, colonize, land colonists)
  actions.push(...getShipActions(state));

  // Diplomacy decisions
  actions.push(...getDiplomacyActions(state));

  return actions;
}

export * from './types.js';
export { getPlanetSliderActions } from './planetStrategy.js';
export { getResearchActions } from './researchStrategy.js';
export { getShipActions } from './shipStrategy.js';
export { getDiplomacyActions } from './diplomacyStrategy.js';
export {
  computeWarState,
  assessInvasionFeasibility,
  computeThreatLevel,
} from './combatEstimate.js';
