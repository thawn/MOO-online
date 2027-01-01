import type { AiGameState, AiAction } from './types.js';
import { getPlanetSliderActions } from './planetStrategy.js';
import { getResearchActions } from './researchStrategy.js';
import { getShipActions } from './shipStrategy.js';
import { getDiplomacyActions } from './diplomacyStrategy.js';
import { getOffensiveTreatyBreakActions, getOffensiveWarDeclarationActions } from './treaties.js';
import { resolveAiConfig, type AiConfig, type DeepPartial } from './config.js';
import { createPlanningContext, type AiPlanningContext } from './planningContext.js';

/**
 * Run a complete AI turn for a player.
 * Analyzes game state and returns a list of actions to take.
 */
export function runAITurn(
  state: AiGameState,
  config: AiConfig | Partial<AiConfig> = resolveAiConfig(),
  existingContext?: AiPlanningContext
): AiAction[] {
  const resolved = resolveAiConfig(config as DeepPartial<AiConfig>);
  const context = existingContext ?? createPlanningContext(state, resolved);
  const actions: AiAction[] = [];

  // Threshold-driven treaty breaks must run before any offensive actions so
  // the server cancels the non-aggression protection in the same turn.
  const treatyBreakActions = getOffensiveTreatyBreakActions(context, resolved);
  const warDeclarationActions = getOffensiveWarDeclarationActions(context, resolved);
  const handledOpponentIds = new Set<number>();
  for (const action of [...treatyBreakActions, ...warDeclarationActions]) {
    if (
      (action.type === 'breakTreaty' || action.type === 'offerTreaty') &&
      'opponentId' in action
    ) {
      handledOpponentIds.add(action.opponentId);
    }
  }
  actions.push(...treatyBreakActions, ...warDeclarationActions);

  // Planet slider adjustments
  actions.push(...getPlanetSliderActions(context, resolved));

  // Research decisions
  actions.push(...getResearchActions(context.state, resolved));

  // Ship management (designs, build, move, colonize, land colonists)
  actions.push(...getShipActions(context, resolved));

  // Diplomacy decisions (skip opponents already marked for a break this turn)
  actions.push(...getDiplomacyActions(context.state, resolved, handledOpponentIds));

  return actions;
}

export * from './types.js';
export * from './config.js';
export * from './difficulty.js';
export * from './treaties.js';
export * from './expansion.js';
export { getPlanetSliderActions } from './planetStrategy.js';
export { getResearchActions } from './researchStrategy.js';
export { getShipActions } from './shipStrategy.js';
export { getDiplomacyActions } from './diplomacyStrategy.js';
export { advanceDiplomaticIntents } from './diplomacyIntent.js';
export { evaluateAttackCampaign, evaluateAllAttackCampaigns } from './attackCampaign.js';
export {
  evaluateCampaignCanWin,
  reconcileAttackCampaigns,
  getActiveCampaignAgainst,
  getCampaignAgainst,
  isCampaignAbandonedAgainst,
  getRemainingCampaignTargets,
} from './attackCampaignLifecycle.js';
export type { AttackCampaignUpdate } from './attackCampaignLifecycle.js';
export {
  getActiveCampaignNeeds,
  getActiveCampaignStarIds,
  getCampaignTransportStatus,
  getCampaignTransferTroopActions,
} from './attackCampaignExecution.js';
export type {
  AttackCampaign,
  PlanetAssaultEstimate,
  SystemAssaultEstimate,
} from './attackCampaign.js';
export type { DiplomaticIntentUpdate } from './diplomacyIntent.js';
export { assessInvasionFeasibility, computeThreatLevel } from './combatEstimate.js';
export { createPlanningContext, resolvePlanningContext } from './planningContext.js';
export type { AiPlanningContext } from './planningContext.js';
