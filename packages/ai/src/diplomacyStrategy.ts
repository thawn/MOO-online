import type { AiGameState, AiAction } from './types.js';
import { treatyAcceptanceProbability, TREATY_COOLDOWN_TURNS } from '@mooo/shared';
import type { TreatyType } from '@mooo/shared';

/**
 * AI diplomacy strategy.
 * Every TREATY_COOLDOWN_TURNS, evaluates whether to propose a new treaty
 * or break an existing one based on standing.
 */
export function getDiplomacyActions(state: AiGameState): AiAction[] {
  const actions: AiAction[] = [];
  const { turn, diplomaticStates, player } = state;

  if (!diplomaticStates) return actions;

  for (const dipState of diplomaticStates) {
    const { opponentId, standing, treaty, lastProposalTurn, lastStandingImprovedTurn } = dipState;

    // AI is less willing to propose than to accept (shift by +5)
    const proposalStanding = standing - 5;

    // Determine ideal treaty type for the AI based on current standing
    const idealTreaty = getIdealTreaty(proposalStanding);

    if (!idealTreaty) continue;

    // Bypass for war declarations or when a positive standing action was taken after the last proposal
    if (
      lastProposalTurn &&
      idealTreaty !== 'war' &&
      !(lastStandingImprovedTurn && lastStandingImprovedTurn > lastProposalTurn) &&
      turn - lastProposalTurn < TREATY_COOLDOWN_TURNS
    )
      continue;

    // If current treaty is worse than ideal (lower in hierarchy), propose upgrade
    if (treaty) {
      const currentIdx = TREATY_HIERARCHY.indexOf(treaty);
      const idealIdx = TREATY_HIERARCHY.indexOf(idealTreaty);

      if (idealIdx > currentIdx + 1) {
        // Standing significantly better than current treaty — propose upgrade
        const prob = treatyAcceptanceProbability(standing, idealTreaty);
        if (prob > 0.6) {
          actions.push({ type: 'offerTreaty', opponentId, treatyType: idealTreaty });
        }
      } else if (idealIdx < currentIdx) {
        // Standing significantly worse — break current treaty
        actions.push({ type: 'breakTreaty', opponentId });
      }
    } else {
      // No treaty — propose one if standing is high enough
      const prob = treatyAcceptanceProbability(standing, idealTreaty);
      if (prob > 0.5) {
        actions.push({ type: 'offerTreaty', opponentId, treatyType: idealTreaty });
      }
    }
  }

  return actions;
}

/** Treaty hierarchy from worst to best. */
const TREATY_HIERARCHY: readonly TreatyType[] = [
  'war',
  'ceasefire',
  'peace',
  'non_aggression',
  'mutual_defense',
  'alliance',
];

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
