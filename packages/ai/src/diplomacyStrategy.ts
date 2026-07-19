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
  const { turn, diplomaticStates } = state;

  if (!diplomaticStates) return actions;

  for (const dipState of diplomaticStates) {
    const { opponentId, standing, treaty, lastProposalTurn, lastStandingImprovedTurn } = dipState;

    // -5 for proposing (harder to propose), +5 for breaking (harder to break)
    const proposalStanding = standing - 5;
    const breakStanding = standing + 5;

    // Determine ideal treaty types
    const proposeIdealTreaty = getIdealTreaty(proposalStanding);
    const breakIdealTreaty = getIdealTreaty(breakStanding);

    if (!proposeIdealTreaty && !breakIdealTreaty && !treaty) continue;

    // Bypass for war declarations or when a positive standing action was taken after the last proposal
    if (
      lastProposalTurn &&
      proposeIdealTreaty !== 'war' &&
      !(lastStandingImprovedTurn && lastStandingImprovedTurn > lastProposalTurn) &&
      turn - lastProposalTurn < TREATY_COOLDOWN_TURNS
    )
      continue;

    // If current treaty is worse than ideal (lower in hierarchy), propose upgrade
    if (treaty && proposeIdealTreaty) {
      const currentIdx = TREATY_HIERARCHY.indexOf(treaty);
      const proposeIdx = TREATY_HIERARCHY.indexOf(proposeIdealTreaty);

      if (proposeIdx > currentIdx + 1) {
        // Standing significantly better than current treaty — propose upgrade
        const prob = treatyAcceptanceProbability(standing, proposeIdealTreaty);
        if (prob > 0.6) {
          actions.push({ type: 'offerTreaty', opponentId, treatyType: proposeIdealTreaty });
        }
      }
    }

    // Break decision uses +5 offset and requires downgrade:
    // - 2+ levels for NAG+ treaties (hard to break)
    // - any downgrade for ceasefire (wartime agreement, break if relationship worsens)
    // If standing is so low that no treaty qualifies (breakIdealTreaty is null),
    // treat it as "worse than war" and break any NAG+ treaty.
    if (treaty) {
      const currentIdx = TREATY_HIERARCHY.indexOf(treaty);
      if (treaty === 'war') continue; // can't break war

      const effectiveBreakIdx = breakIdealTreaty ? TREATY_HIERARCHY.indexOf(breakIdealTreaty) : -1;
      const minDowngrade = currentIdx <= TREATY_HIERARCHY.indexOf('ceasefire') ? 0 : 2;
      if (effectiveBreakIdx < currentIdx - minDowngrade) {
        actions.push({ type: 'breakTreaty', opponentId });
      }
    }

    if (!treaty && proposeIdealTreaty) {
      // No treaty — propose one if standing is high enough
      const prob = treatyAcceptanceProbability(standing, proposeIdealTreaty);
      if (prob > 0.5) {
        actions.push({ type: 'offerTreaty', opponentId, treatyType: proposeIdealTreaty });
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
