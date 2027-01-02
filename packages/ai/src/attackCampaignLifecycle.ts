import { planetCompensationValue } from '@mooo/shared';
import type { PlanetWithStats } from '@mooo/shared';
import { DEFAULT_AI_CONFIG, type AiConfig } from './config.js';
import {
  getCampaignCreditIncome,
  type AttackCampaign,
  type CampaignEvaluator,
} from './attackCampaign.js';
import {
  estimateOwnOffensiveFleetPower,
  estimateVisibleOffensiveFleetByOpponent,
} from './military.js';
import { resolveStateView, type AiStateView } from './stateView.js';
import {
  isPlanningContext,
  resolvePlanningContext,
  type AiPlanningContext,
} from './planningContext.js';
import type { AiAttackCampaignState, AiGameState, AttackCampaignTarget } from './types.js';

export interface CampaignWinnability {
  canWin: boolean;
  opponentStronger: boolean;
  feasible: boolean;
  missingTargetIds: number[];
  evaluation: AttackCampaign;
}

export interface AttackCampaignUpdate {
  opponentId: number;
  campaign: AiAttackCampaignState;
}

type LifecycleInput = AiGameState | AiStateView | AiPlanningContext;

function viewOf(input: LifecycleInput): AiStateView {
  return resolveStateView(input);
}

function knownPlanet(input: LifecycleInput, planetId: number): PlanetWithStats | undefined {
  return viewOf(input).planetsById.get(planetId);
}

function stateOf(input: LifecycleInput): AiGameState {
  return 'state' in input && 'planetsById' in input ? input.state : (input as AiGameState);
}

export function getCampaignAgainst(
  state: LifecycleInput,
  opponentId: number
): AiAttackCampaignState | undefined {
  return stateOf(state).attackCampaigns?.find((campaign) => campaign.opponentId === opponentId);
}

export function getActiveCampaignAgainst(
  state: LifecycleInput,
  opponentId: number
): AiAttackCampaignState | undefined {
  const campaign = getCampaignAgainst(state, opponentId);
  return campaign?.status === 'active' ? campaign : undefined;
}

export function isCampaignAbandonedAgainst(state: LifecycleInput, opponentId: number): boolean {
  return getCampaignAgainst(state, opponentId)?.status === 'abandoned';
}

export function getRemainingCampaignTargets(
  state: LifecycleInput,
  campaign: AiAttackCampaignState
): AttackCampaignTarget[] {
  return campaign.targetPlanets.filter((target) => {
    const planet = knownPlanet(state, target.planetId);
    return planet?.owner_id === campaign.opponentId;
  });
}

export function isOpponentStronger(state: LifecycleInput, opponentId: number): boolean {
  const ownFleet = estimateOwnOffensiveFleetPower(state);
  const enemyFleet = estimateVisibleOffensiveFleetByOpponent(state).get(opponentId) ?? 0;
  return enemyFleet > ownFleet;
}

/**
 * Check whether the fixed campaign targets are still militarily feasible.
 * This intentionally ignores profitability: once at war the AI keeps its
 * original objective while it can still win it.
 */
export function evaluateCampaignCanWin(
  input: LifecycleInput,
  opponentId: number,
  targetPlanetIds: number[],
  config: AiConfig = DEFAULT_AI_CONFIG,
  evaluator?: CampaignEvaluator
): CampaignWinnability {
  const uniqueIds = [...new Set(targetPlanetIds)];
  const context = resolvePlanningContext(input, config);
  const evaluation = (evaluator ?? context.evaluateCampaign)(opponentId, {
    targetPlanetIds: new Set(uniqueIds),
    requireProfit: false,
  });
  const selectedIds = new Set(evaluation.targetPlanetIds);
  const missingTargetIds = uniqueIds.filter((id) => !selectedIds.has(id));
  const feasible = missingTargetIds.length === 0;
  const opponentStronger = isOpponentStronger(input, opponentId);
  return {
    canWin: feasible && !opponentStronger,
    opponentStronger,
    feasible,
    missingTargetIds,
    evaluation,
  };
}

function cloneTargets(targets: AttackCampaignTarget[]): AttackCampaignTarget[] {
  return targets.map((target) => ({ ...target }));
}

function findExpansionCandidates(
  context: AiPlanningContext,
  opponentId: number,
  currentTargets: AttackCampaignTarget[],
  config: AiConfig
): AttackCampaignTarget[] {
  const state = context.state;
  const currentIds = new Set(currentTargets.map((target) => target.planetId));
  const income = getCampaignCreditIncome(state);
  const byId = context.planetsById;

  const candidates = [...byId.values()].filter(
    (planet) => planet.owner_id === opponentId && !currentIds.has(planet.id)
  );
  candidates.sort(
    (a, b) =>
      planetCompensationValue(b.population ?? 0, b.max_pop, income, b.special ?? 'none') -
      planetCompensationValue(a.population ?? 0, a.max_pop, income, a.special ?? 'none')
  );

  let accepted = cloneTargets(currentTargets);
  let baseline = context.evaluateCampaign(opponentId, {
    targetPlanetIds: new Set(accepted.map((target) => target.planetId)),
    requireProfit: false,
  });
  const margin = Math.max(0, config.military.attackProfitMargin);
  const added: AttackCampaignTarget[] = [];

  for (const candidate of candidates) {
    const candidateTarget: AttackCampaignTarget = {
      planetId: candidate.id,
      starId: candidate.star_id,
      origin: 'expansion',
      addedTurn: state.turn,
    };
    const probeTargets = [...accepted, candidateTarget];
    const probeIds = new Set(probeTargets.map((target) => target.planetId));
    const combined = context.evaluateCampaign(opponentId, {
      targetPlanetIds: probeIds,
      requireProfit: false,
    });
    const selectedIds = new Set(combined.targetPlanetIds);
    if (![...probeIds].every((id) => selectedIds.has(id))) continue;

    const deltaGain = combined.totalGain - baseline.totalGain;
    const deltaCost = combined.totalCost - baseline.totalCost;
    if (deltaGain <= 0) continue;
    if (deltaGain <= deltaCost * (1 + margin)) continue;
    if (isOpponentStronger(context, opponentId)) continue;

    accepted = probeTargets;
    baseline = combined;
    added.push(candidateTarget);
  }
  return added;
}

/**
 * Update persisted campaign lifecycles for one AI turn:
 * reconcile captured targets, expand after the first capture while winning,
 * update abandonment hysteresis, and complete/abandon campaigns.
 *
 * Returns the desired records for every active/pending war campaign that
 * changed or needs persisting. The caller applies them to the DAO and state.
 */
export function reconcileAttackCampaigns(
  input: LifecycleInput,
  config: AiConfig = DEFAULT_AI_CONFIG,
  existingContext?: AiPlanningContext
): AttackCampaignUpdate[] {
  const state = stateOf(input);
  const context =
    existingContext ?? (isPlanningContext(input) ? input : resolvePlanningContext(state, config));
  const updates: AttackCampaignUpdate[] = [];
  for (const campaign of state.attackCampaigns ?? []) {
    const dip = state.diplomaticStates?.find((d) => d.opponentId === campaign.opponentId);

    if (campaign.status === 'pending') {
      if (dip?.treaty === 'war') {
        updates.push({
          opponentId: campaign.opponentId,
          campaign: { ...campaign, status: 'active', updatedTurn: state.turn },
        });
      }
      continue;
    }
    if (campaign.status !== 'active') continue;

    if (dip?.treaty !== 'war') {
      updates.push({
        opponentId: campaign.opponentId,
        campaign: {
          ...campaign,
          status: 'abandoned',
          unwinnableTurns: 0,
          abandonedTurn: state.turn,
          abandonReason: 'war_ended',
          updatedTurn: state.turn,
        },
      });
      continue;
    }

    let remaining = cloneTargets(campaign.targetPlanets);
    let capturedInitialTargets = campaign.capturedInitialTargets;
    const beforeRemaining = remaining;
    remaining = remaining.filter((target) => {
      const planet = knownPlanet(context, target.planetId);
      if (planet?.owner_id === campaign.opponentId) return true;
      if (target.origin === 'initial' && planet?.owner_id === state.player.id) {
        capturedInitialTargets++;
      }
      return false;
    });

    if (remaining.length === 0 && capturedInitialTargets === 0) {
      updates.push({
        opponentId: campaign.opponentId,
        campaign: {
          ...campaign,
          targetPlanets: [],
          status: 'abandoned',
          unwinnableTurns: 0,
          abandonedTurn: state.turn,
          abandonReason: 'targets_lost',
          updatedTurn: state.turn,
        },
      });
      continue;
    }

    const existingIds = remaining.map((target) => target.planetId);
    const baseWinnability = evaluateCampaignCanWin(
      context,
      campaign.opponentId,
      existingIds,
      config,
      context.evaluateCampaign
    );
    let unwinnableTurns = campaign.unwinnableTurns;

    // Expansion is only available after the first initial objective was
    // captured and while the remaining campaign can still be won.
    if (capturedInitialTargets > 0 && baseWinnability.canWin) {
      const added = findExpansionCandidates(context, campaign.opponentId, remaining, config);
      if (added.length > 0) {
        remaining = [...remaining, ...added];
      }
    }

    // If the original objectives are all captured (and no expansion was
    // added), the campaign is complete even if the opponent is still strong.
    if (remaining.length === 0 && capturedInitialTargets > 0) {
      updates.push({
        opponentId: campaign.opponentId,
        campaign: {
          ...campaign,
          targetPlanets: [],
          capturedInitialTargets,
          unwinnableTurns: 0,
          status: 'completed',
          updatedTurn: state.turn,
        },
      });
      continue;
    }

    if (!baseWinnability.canWin) {
      const expansionTargets = remaining.filter((target) => target.origin === 'expansion');
      if (expansionTargets.length > 0) {
        remaining = remaining.filter((target) => target.origin !== 'expansion');
        const baseOriginal = evaluateCampaignCanWin(
          context,
          campaign.opponentId,
          remaining.map((target) => target.planetId),
          config,
          context.evaluateCampaign
        );
        if (baseOriginal.canWin || remaining.length === 0) {
          unwinnableTurns = 0;
        } else {
          unwinnableTurns++;
        }
      } else {
        unwinnableTurns++;
      }
    } else {
      unwinnableTurns = 0;
    }

    const hysteresis = Math.max(1, config.military.campaignAbandonHysteresisTurns);
    if (unwinnableTurns >= hysteresis) {
      updates.push({
        opponentId: campaign.opponentId,
        campaign: {
          ...campaign,
          targetPlanets: remaining,
          capturedInitialTargets,
          unwinnableTurns,
          status: 'abandoned',
          abandonedTurn: state.turn,
          abandonReason: baseWinnability.opponentStronger
            ? 'opponent_stronger'
            : baseWinnability.feasible
              ? 'cannot_win'
              : 'targets_infeasible',
          updatedTurn: state.turn,
        },
      });
      continue;
    }

    if (remaining.length === 0) {
      updates.push({
        opponentId: campaign.opponentId,
        campaign: {
          ...campaign,
          targetPlanets: [],
          capturedInitialTargets,
          unwinnableTurns,
          status: 'completed',
          updatedTurn: state.turn,
        },
      });
      continue;
    }

    // Persist whenever targets/captures/counters changed.
    const changed =
      capturedInitialTargets !== campaign.capturedInitialTargets ||
      unwinnableTurns !== campaign.unwinnableTurns ||
      remaining.length !== beforeRemaining.length ||
      remaining.some(
        (target, index) =>
          target.planetId !== campaign.targetPlanets[index]?.planetId ||
          target.origin !== campaign.targetPlanets[index]?.origin
      );
    if (changed) {
      updates.push({
        opponentId: campaign.opponentId,
        campaign: {
          ...campaign,
          targetPlanets: remaining,
          capturedInitialTargets,
          unwinnableTurns,
          updatedTurn: state.turn,
        },
      });
    }
  }
  return updates;
}
