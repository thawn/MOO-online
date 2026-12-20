import type { AiGameState, AiAction } from './types.js';
import { getPlanetSliderActions } from './planetStrategy.js';
import { getResearchActions } from './researchStrategy.js';
import { getShipActions } from './shipStrategy.js';
import { getDiplomacyActions } from './diplomacyStrategy.js';
import { resolveAiConfig, type AiConfig, type DeepPartial } from './config.js';

/**
 * Run a complete AI turn for a player.
 * Analyzes game state and returns a list of actions to take.
 */
export function runAITurn(
  state: AiGameState,
  config: AiConfig | Partial<AiConfig> = resolveAiConfig()
): AiAction[] {
  const resolved = resolveAiConfig(config as DeepPartial<AiConfig>);
  const actions: AiAction[] = [];

  // Planet slider adjustments
  actions.push(...getPlanetSliderActions(state, resolved));

  // Research decisions
  actions.push(...getResearchActions(state, resolved));

  // Ship management (designs, build, move, colonize, land colonists)
  actions.push(...getShipActions(state, resolved));

  // Diplomacy decisions
  actions.push(...getDiplomacyActions(state, resolved));

  return actions;
}

export * from './types.js';
export * from './config.js';
export { getPlanetSliderActions } from './planetStrategy.js';
export { getResearchActions } from './researchStrategy.js';
export { getShipActions } from './shipStrategy.js';
export { getDiplomacyActions } from './diplomacyStrategy.js';
export { assessInvasionFeasibility, computeThreatLevel } from './combatEstimate.js';
