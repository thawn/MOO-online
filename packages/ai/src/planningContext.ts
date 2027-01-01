import {
  computeThreatLevel,
  isAiStateView,
  resolveStateView,
  type AiStateView,
} from './stateView.js';
import { DEFAULT_AI_CONFIG, type AiConfig } from './config.js';
import {
  createCampaignEvaluator,
  evaluateAllAttackCampaigns,
  type AttackCampaign,
  type CampaignEvaluator,
} from './attackCampaign.js';
import { getActiveCampaignNeeds, type ActiveCampaignNeeds } from './attackCampaignExecution.js';
import { createShipInventory, type ShipInventory } from './ship/inventory.js';
import type { AiGameState } from './types.js';

/** Per-turn AI planning context shared by every strategy. */
export interface AiPlanningContext extends AiStateView {
  readonly threatLevel: number;
  readonly campaigns: ReadonlyMap<number, AttackCampaign>;
  readonly evaluateCampaign: CampaignEvaluator;
  readonly activeCampaignNeeds: ActiveCampaignNeeds[];
  readonly inventory: ShipInventory;
}

export function createPlanningContext(
  state: AiGameState,
  config: AiConfig = DEFAULT_AI_CONFIG
): AiPlanningContext {
  const view = resolveStateView(state, config);
  const evaluateCampaign = createCampaignEvaluator(view, config);
  const campaigns = evaluateAllAttackCampaigns(view, config, evaluateCampaign);
  const threatLevel = computeThreatLevel(view);
  const inventory = createShipInventory(state);

  let activeNeeds: ActiveCampaignNeeds[] | undefined;
  const context = {
    ...view,
    config,
    threatLevel,
    campaigns,
    evaluateCampaign,
    inventory,
    get activeCampaignNeeds(): ActiveCampaignNeeds[] {
      if (!activeNeeds) activeNeeds = getActiveCampaignNeeds(state);
      return activeNeeds;
    },
  };
  return context;
}

export function isPlanningContext(
  input: AiGameState | AiStateView | AiPlanningContext
): input is AiPlanningContext {
  return 'campaigns' in input && 'evaluateCampaign' in input;
}

export function resolvePlanningContext(
  input: AiGameState | AiStateView | AiPlanningContext,
  config: AiConfig = DEFAULT_AI_CONFIG
): AiPlanningContext {
  if (isPlanningContext(input)) return input;
  const state = isAiStateView(input) ? input.state : input;
  return createPlanningContext(state, config);
}
