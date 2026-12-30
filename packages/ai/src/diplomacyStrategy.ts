import type { AiGameState, AiAction } from './types.js';
import {
  canOfferTreaty,
  treatyAcceptanceProbability,
  treatyStandingDeficit,
  TREATY_COOLDOWN_TURNS,
  TREATY_HIERARCHY,
  isIndependentAgreement,
} from '@mooo/shared';
import type { TreatyType } from '@mooo/shared';
import { DEFAULT_AI_CONFIG, type AiConfig } from './config.js';

/**
 * AI diplomacy strategy.
 * Treaty changes are driven by a persistent posture (see diplomacyIntent.ts).
 * War, peace, upgrades and trade are only proposed from the matching posture,
 * with hysteresis, proposal cooldowns, and a grace period after treaty changes.
 * Legacy states without a persisted posture fall back to the original
 * standing-threshold behavior.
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
      jointResearchActive,
      lastProposalTurn,
      treatyLocked,
      sweetenerCapacity = 0,
      underAttack = false,
    } = dipState;

    // During an accepted AI-offered treaty's goodwill lock the AI cannot change
    // treaties or propose upgrades unless the treaty was already broken by an attack.
    if (treatyLocked) continue;

    const capacity = Math.max(0, sweetenerCapacity);
    const canSweeten = (type: TreatyType): boolean => {
      const deficit = treatyStandingDeficit(type, standing, thresholdFactor);
      return deficit <= 0 || capacity + 0.005 >= deficit;
    };
    const feasibleProposal = (type: TreatyType, threshold: number): boolean => {
      const deficit = treatyStandingDeficit(type, standing, thresholdFactor);
      if (deficit > 0) return canSweeten(type);
      return treatyAcceptanceProbability(standing, type, thresholdFactor) > threshold;
    };

    const hasPosture = dipState.posture !== undefined;

    if (hasPosture) {
      const posture = dipState.posture ?? 'neutral';
      const graceActive =
        treaty !== undefined &&
        dipState.treatyCreatedTurn !== undefined &&
        turn - dipState.treatyCreatedTurn < config.diplomacy.treatyChangeGraceTurns;
      if (graceActive) continue;

      const cooldown = config.diplomacy.aiProposalCooldownTurns;
      if (lastProposalTurn && lastProposalTurn > 0 && turn - lastProposalTurn < cooldown) {
        continue;
      }

      // Hostile posture does not negotiate; war/break actions come from the
      // offensive planner so they are ordered before attacks.
      if (posture === 'hostile') continue;

      if (treaty === 'war') {
        if (posture !== 'seeking_peace' || !diplomacyEnabled) continue;
        for (const candidate of ['peace', 'ceasefire'] as const) {
          if (
            canOfferTreaty(treaty, candidate) &&
            feasibleProposal(candidate, config.diplomacy.proposeProbabilityThreshold)
          ) {
            actions.push({ type: 'offerTreaty', opponentId, treatyType: candidate });
            break;
          }
        }
        continue;
      }

      if (posture !== 'friendly') continue;
      if (!diplomacyEnabled) continue;

      const proposalStanding =
        standing - config.diplomacy.proposalStandingOffset - config.diplomacy.treatyAggressiveness;
      const rawProposal = getIdealTreaty(proposalStanding, thresholdFactor);
      const canProposePeaceTier = treaty === 'ceasefire';
      const proposeIdealTreaty =
        rawProposal &&
        rawProposal !== 'war' &&
        (canProposePeaceTier || (rawProposal !== 'peace' && rawProposal !== 'ceasefire')) &&
        canOfferTreaty(treaty, rawProposal)
          ? rawProposal
          : null;

      let chosenProposal: TreatyType | null = null;

      if (treaty && !isIndependentAgreement(treaty) && proposeIdealTreaty) {
        const currentIdx = TREATY_HIERARCHY.indexOf(treaty);
        const proposeIdx = TREATY_HIERARCHY.indexOf(proposeIdealTreaty);
        const requiredGap = currentIdx < TREATY_HIERARCHY.indexOf('peace') ? 1 : 2;
        if (proposeIdx >= currentIdx + requiredGap) {
          if (feasibleProposal(proposeIdealTreaty, config.diplomacy.upgradeProbabilityThreshold)) {
            chosenProposal = proposeIdealTreaty;
          }
        }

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

      if ((!treaty || isIndependentAgreement(treaty)) && proposeIdealTreaty) {
        if (feasibleProposal(proposeIdealTreaty, config.diplomacy.proposeProbabilityThreshold)) {
          chosenProposal = proposeIdealTreaty;
        }
      }

      if (chosenProposal) {
        actions.push({ type: 'offerTreaty', opponentId, treatyType: chosenProposal });
      }

      if (
        !tradeActive &&
        canOfferTreaty(treaty, 'trade') &&
        actions.length === actionCount &&
        feasibleProposal('trade', config.diplomacy.tradeProbabilityThreshold)
      ) {
        actions.push({ type: 'offerTreaty', opponentId, treatyType: 'trade' });
      }
      if (
        !jointResearchActive &&
        canOfferTreaty(treaty, 'joint_research') &&
        actions.length === actionCount &&
        feasibleProposal('joint_research', config.diplomacy.tradeProbabilityThreshold)
      ) {
        actions.push({ type: 'offerTreaty', opponentId, treatyType: 'joint_research' });
      }
      continue;
    }

    // ── Legacy path for states without persisted posture ───────────────────
    const proposalStanding =
      standing - config.diplomacy.proposalStandingOffset - config.diplomacy.treatyAggressiveness;
    const breakStanding =
      standing + config.diplomacy.breakStandingOffset - config.diplomacy.treatyAggressiveness;

    const rawProposal = getIdealTreaty(proposalStanding, thresholdFactor);
    const proposeIdealTreaty =
      rawProposal && canOfferTreaty(treaty, rawProposal) ? rawProposal : null;
    const breakIdealTreaty = getIdealTreaty(breakStanding, thresholdFactor);

    if (
      !proposeIdealTreaty &&
      !breakIdealTreaty &&
      (!treaty || isIndependentAgreement(treaty)) &&
      tradeActive &&
      jointResearchActive
    )
      continue;

    if (
      lastProposalTurn &&
      proposeIdealTreaty !== 'war' &&
      turn - lastProposalTurn < TREATY_COOLDOWN_TURNS
    )
      continue;

    let chosenProposal: TreatyType | null = null;

    if (
      treaty &&
      !isIndependentAgreement(treaty) &&
      proposeIdealTreaty &&
      proposeIdealTreaty !== 'war'
    ) {
      const currentIdx = TREATY_HIERARCHY.indexOf(treaty);
      const proposeIdx = TREATY_HIERARCHY.indexOf(proposeIdealTreaty);
      const currentIsWarTier = currentIdx < TREATY_HIERARCHY.indexOf('peace');
      const requiredGap = currentIsWarTier ? 1 : 2;
      if (proposeIdx >= currentIdx + requiredGap) {
        if (feasibleProposal(proposeIdealTreaty, config.diplomacy.upgradeProbabilityThreshold)) {
          chosenProposal = proposeIdealTreaty;
        }
      }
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

    if ((!treaty || isIndependentAgreement(treaty)) && proposeIdealTreaty) {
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

    if (!chosenProposal && underAttack) {
      const fallback: TreatyType | null =
        treaty === 'war'
          ? 'ceasefire'
          : !treaty || isIndependentAgreement(treaty) || treaty === 'peace'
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

    if (treaty && treaty !== 'war' && !isIndependentAgreement(treaty)) {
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
          actions.push({ type: 'breakTreaty', opponentId, treatyType: treaty });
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
    if (
      diplomacyEnabled &&
      !jointResearchActive &&
      canOfferTreaty(treaty, 'joint_research') &&
      actions.length === actionCount &&
      feasibleProposal('joint_research', config.diplomacy.tradeProbabilityThreshold)
    ) {
      actions.push({ type: 'offerTreaty', opponentId, treatyType: 'joint_research' });
    }
  }

  return actions;
}

/**
 * Get the ideal treaty type for a given standing level, ignoring transition
 * rules. Uses the sigmoid to find the highest treaty type where acceptance
 * probability is at least 50%.
 */
function getIdealTreaty(standing: number, thresholdFactor = 1): TreatyType | null {
  for (let i = TREATY_HIERARCHY.length - 1; i >= 0; i--) {
    const treatyType = TREATY_HIERARCHY[i];
    const prob = treatyAcceptanceProbability(standing, treatyType, thresholdFactor);
    if (prob >= 0.5) {
      return treatyType;
    }
  }
  return null;
}
