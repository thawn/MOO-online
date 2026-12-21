import type { AiGameState, AiAction } from './types.js';
import { treatyAcceptanceProbability, TREATY_COOLDOWN_TURNS, TREATY_HIERARCHY } from '@mooo/shared';
import type { TreatyType } from '@mooo/shared';
import { DEFAULT_AI_CONFIG, type AiConfig } from './config.js';

/**
 * AI diplomacy strategy.
 * Every TREATY_COOLDOWN_TURNS, evaluates whether to propose a new treaty
 * or break an existing one based on standing.
 */
export function getDiplomacyActions(
  state: AiGameState,
  config: AiConfig = DEFAULT_AI_CONFIG,
  excludeOpponentIds?: Set<number>
): AiAction[] {
  const actions: AiAction[] = [];
  const { turn, diplomaticStates } = state;

  if (!diplomaticStates) return actions;

  for (const dipState of diplomaticStates) {
    if (excludeOpponentIds?.has(dipState.opponentId)) continue;
    const actionCount = actions.length;
    const {
      opponentId,
      standing,
      previousStanding,
      treaty,
      tradeActive,
      lastProposalTurn,
      lastStandingImprovedTurn,
    } = dipState;

    // Offsets make proposing harder and breaking harder; aggressiveness shifts
    // both toward hostility.
    const proposalStanding =
      standing - config.diplomacy.proposalStandingOffset - config.diplomacy.treatyAggressiveness;
    const breakStanding =
      standing + config.diplomacy.breakStandingOffset - config.diplomacy.treatyAggressiveness;

    // Determine ideal treaty types
    const proposeIdealTreaty = getIdealTreaty(proposalStanding);
    const breakIdealTreaty = getIdealTreaty(breakStanding);

    if (!proposeIdealTreaty && !breakIdealTreaty && !treaty && tradeActive) continue;

    // Bypass for war declarations or when a positive standing action was taken after the last proposal
    if (
      lastProposalTurn &&
      proposeIdealTreaty !== 'war' &&
      !(lastStandingImprovedTurn && lastStandingImprovedTurn > lastProposalTurn) &&
      turn - lastProposalTurn < TREATY_COOLDOWN_TURNS
    )
      continue;

    // If current treaty is worse than ideal (lower in hierarchy), propose upgrade
    if (treaty && treaty !== 'trade' && proposeIdealTreaty) {
      const currentIdx = TREATY_HIERARCHY.indexOf(treaty);
      const proposeIdx = TREATY_HIERARCHY.indexOf(proposeIdealTreaty);

      if (proposeIdx > currentIdx + 1) {
        // Standing significantly better than current treaty — propose upgrade
        const prob = treatyAcceptanceProbability(standing, proposeIdealTreaty);
        if (prob > config.diplomacy.upgradeProbabilityThreshold) {
          actions.push({ type: 'offerTreaty', opponentId, treatyType: proposeIdealTreaty });
        }
      }
    }

    // Break decision: only consider breaking when standing was already below
    // the current treaty's threshold, AND the standing delta this turn
    // fell by more than -2 points. Small erosion (passive decay, minor skirmish)
    // is not enough to trigger a break.
    if (treaty && treaty !== 'war' && treaty !== 'trade') {
      const currentIdx = TREATY_HIERARCHY.indexOf(treaty);
      const standingDelta = previousStanding != null ? standing - previousStanding : 0;
      if (standingDelta < -config.diplomacy.breakStandingDelta) {
        const effectiveBreakIdx = breakIdealTreaty
          ? TREATY_HIERARCHY.indexOf(breakIdealTreaty)
          : -1;
        const minDowngrade =
          currentIdx <= TREATY_HIERARCHY.indexOf('ceasefire')
            ? 0
            : config.diplomacy.minTreatyDowngrade;
        if (effectiveBreakIdx < currentIdx - minDowngrade) {
          actions.push({ type: 'breakTreaty', opponentId });
        }
      }
    }

    if ((!treaty || treaty === 'trade') && proposeIdealTreaty) {
      // No treaty — propose one if standing is high enough
      const prob = treatyAcceptanceProbability(standing, proposeIdealTreaty);
      if (prob > config.diplomacy.proposeProbabilityThreshold) {
        actions.push({ type: 'offerTreaty', opponentId, treatyType: proposeIdealTreaty });
      }
    }

    if (
      !tradeActive &&
      treaty !== 'trade' &&
      treaty !== 'war' &&
      actions.length === actionCount &&
      treatyAcceptanceProbability(standing, 'trade') > config.diplomacy.tradeProbabilityThreshold
    ) {
      actions.push({ type: 'offerTreaty', opponentId, treatyType: 'trade' });
    }
  }

  return actions;
}

/**
 * Get the ideal treaty type for a given standing level.
 * Uses the sigmoid to find the highest treaty type where acceptance probability > 50%.
 */
function getIdealTreaty(standing: number): TreatyType | null {
  // Check from highest to lowest
  for (let i = TREATY_HIERARCHY.length - 1; i >= 0; i--) {
    const treatyType = TREATY_HIERARCHY[i];
    const prob = treatyAcceptanceProbability(standing, treatyType);
    if (prob >= 0.5) {
      return treatyType;
    }
  }
  return null;
}
