import type { AiGameState, AiAction } from './types.js';
import {
  canOfferTreaty,
  treatyAcceptanceProbability,
  treatyStandingDeficit,
  TREATY_COOLDOWN_TURNS,
  TREATY_HIERARCHY,
} from '@mooo/shared';
import type { TreatyType } from '@mooo/shared';
import { DEFAULT_AI_CONFIG, type AiConfig } from './config.js';

/**
 * AI diplomacy strategy.
 * Every TREATY_COOLDOWN_TURNS, evaluates whether to propose a new treaty
 * or break an existing one based on standing. Sweetener capacity is used to
 * bridge a standing gap to a desired treaty's acceptance threshold.
 */
export function getDiplomacyActions(
  state: AiGameState,
  config: AiConfig = DEFAULT_AI_CONFIG,
  excludeOpponentIds?: Set<number>
): AiAction[] {
  const actions: AiAction[] = [];
  const { turn, diplomaticStates } = state;

  if (!diplomaticStates) return actions;
  const diplomacyEnabled = (state.player.diplomacy_enabled ?? 0) > 0;
  const thresholdFactor = state.player.treaty_threshold_factor ?? 1;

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
      treatyLocked,
      sweetenerCapacity = 0,
      underAttack = false,
    } = dipState;

    // During an accepted AI-offered treaty's goodwill lock the AI cannot change
    // treaties or propose upgrades unless the treaty was already broken by an attack.
    if (treatyLocked) continue;

    const capacity = Math.max(0, sweetenerCapacity);
    // Offsets make proposing harder and breaking harder; aggressiveness shifts
    // both toward hostility.
    const proposalStanding =
      standing - config.diplomacy.proposalStandingOffset - config.diplomacy.treatyAggressiveness;
    const breakStanding =
      standing + config.diplomacy.breakStandingOffset - config.diplomacy.treatyAggressiveness;

    // Determine ideal treaty types. Proposals must respect the treaty
    // transition rules (e.g. no 'peace' while not at war); if the ideal treaty
    // is not offerable from the current state, skip rather than proposing a
    // worse fallback like an unintended war declaration.
    const rawProposal = getIdealTreaty(proposalStanding, thresholdFactor);
    const proposeIdealTreaty =
      rawProposal && canOfferTreaty(treaty, rawProposal) ? rawProposal : null;
    const breakIdealTreaty = getIdealTreaty(breakStanding, thresholdFactor);

    if (!proposeIdealTreaty && !breakIdealTreaty && !treaty && tradeActive) continue;

    // Bypass for war declarations or when a positive standing action was taken after the last proposal
    if (
      lastProposalTurn &&
      proposeIdealTreaty !== 'war' &&
      !(lastStandingImprovedTurn && lastStandingImprovedTurn > lastProposalTurn) &&
      turn - lastProposalTurn < TREATY_COOLDOWN_TURNS
    )
      continue;

    const canSweeten = (type: TreatyType): boolean => {
      const deficit = treatyStandingDeficit(type, standing, thresholdFactor);
      return deficit <= 0 || capacity + 0.005 >= deficit;
    };
    const feasibleProposal = (type: TreatyType, threshold: number): boolean => {
      const deficit = treatyStandingDeficit(type, standing, thresholdFactor);
      if (deficit > 0) return canSweeten(type);
      return treatyAcceptanceProbability(standing, type, thresholdFactor) > threshold;
    };

    let chosenProposal: TreatyType | null = null;

    // Existing upgrade logic plus a one-step sweetened upgrade path.
    if (treaty && treaty !== 'trade' && proposeIdealTreaty && proposeIdealTreaty !== 'war') {
      const currentIdx = TREATY_HIERARCHY.indexOf(treaty);
      const proposeIdx = TREATY_HIERARCHY.indexOf(proposeIdealTreaty);

      const currentIsWarTier = currentIdx < TREATY_HIERARCHY.indexOf('peace');
      const requiredGap = currentIsWarTier ? 1 : 2;
      if (proposeIdx >= currentIdx + requiredGap) {
        if (feasibleProposal(proposeIdealTreaty, config.diplomacy.upgradeProbabilityThreshold)) {
          chosenProposal = proposeIdealTreaty;
        }
      }

      // Upgrade one hierarchy step when the gap can be bridged with sweeteners
      // (or when standing already supports it).
      if (!chosenProposal && currentIdx >= 0 && currentIdx < TREATY_HIERARCHY.length - 1) {
        const nextTier = TREATY_HIERARCHY[currentIdx + 1];
        if (
          nextTier &&
          nextTier !== 'war' &&
          canOfferTreaty(treaty, nextTier) &&
          feasibleProposal(nextTier, config.diplomacy.upgradeProbabilityThreshold)
        ) {
          chosenProposal = nextTier;
        }
      }
    }

    // New treaty (or replacing trade-only) proposal.
    if ((!treaty || treaty === 'trade') && proposeIdealTreaty) {
      if (proposeIdealTreaty === 'war') {
        if (
          treatyAcceptanceProbability(standing, proposeIdealTreaty, thresholdFactor) >
          config.diplomacy.proposeProbabilityThreshold
        ) {
          chosenProposal = proposeIdealTreaty;
        }
      } else if (
        feasibleProposal(proposeIdealTreaty, config.diplomacy.proposeProbabilityThreshold)
      ) {
        chosenProposal = proposeIdealTreaty;
      }
    }

    // Attack-prevention fallback: if the AI is under attack and its ideal
    // proposal is not valid from the current transition state, offer the
    // lowest combat-blocking treaty it can bridge to.
    if (!chosenProposal && underAttack) {
      const fallback: TreatyType | null =
        treaty === 'war'
          ? 'ceasefire'
          : !treaty || treaty === 'trade' || treaty === 'peace'
            ? 'non_aggression'
            : null;
      if (
        fallback &&
        canOfferTreaty(treaty, fallback) &&
        feasibleProposal(fallback, config.diplomacy.proposeProbabilityThreshold)
      ) {
        chosenProposal = fallback;
      }
    }

    if (chosenProposal && (diplomacyEnabled || chosenProposal === 'war')) {
      actions.push({ type: 'offerTreaty', opponentId, treatyType: chosenProposal });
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

    if (
      diplomacyEnabled &&
      !tradeActive &&
      canOfferTreaty(treaty, 'trade') &&
      actions.length === actionCount &&
      feasibleProposal('trade', config.diplomacy.tradeProbabilityThreshold)
    ) {
      actions.push({ type: 'offerTreaty', opponentId, treatyType: 'trade' });
    }
  }

  return actions;
}

/**
 * Get the ideal treaty type for a given standing level, ignoring transition
 * rules. Used for break decisions.
 * Uses the sigmoid to find the highest treaty type where acceptance probability > 50%.
 */
function getIdealTreaty(standing: number, thresholdFactor = 1): TreatyType | null {
  // Check from highest to lowest
  for (let i = TREATY_HIERARCHY.length - 1; i >= 0; i--) {
    const treatyType = TREATY_HIERARCHY[i];
    const prob = treatyAcceptanceProbability(standing, treatyType, thresholdFactor);
    if (prob >= 0.5) {
      return treatyType;
    }
  }
  return null;
}
