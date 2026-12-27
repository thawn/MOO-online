import { getTreatyThreshold } from '@mooo/shared';
import type { AiConfig } from './config.js';
import { hasOffensiveAdvantage } from './treaties.js';
import type { AiDiplomaticPosture, AiDiplomaticState, AiGameState } from './types.js';

export interface DiplomaticIntentUpdate {
  opponentId: number;
  posture: AiDiplomaticPosture;
  pendingPosture?: AiDiplomaticPosture;
  pendingPostureTurns: number;
  postureChangedTurn: number;
}

function friendlyThreshold(config: AiConfig): number {
  return config.diplomacy.postureFriendlyStanding + config.diplomacy.treatyAggressiveness * 10;
}

function hostileThreshold(config: AiConfig): number {
  return config.diplomacy.postureHostileStanding + config.diplomacy.treatyAggressiveness * 10;
}

function desiredPosture(
  state: AiGameState,
  dip: AiDiplomaticState,
  config: AiConfig
): AiDiplomaticPosture {
  const current = dip.posture ?? 'neutral';

  if (dip.treaty === 'war') {
    const warTurns =
      dip.treatyCreatedTurn !== undefined
        ? Math.max(0, state.turn - dip.treatyCreatedTurn)
        : Number.POSITIVE_INFINITY;
    if (warTurns < config.diplomacy.minWarTurns) return 'war';
    const ceasefireThreshold = getTreatyThreshold(
      'ceasefire',
      state.player.treaty_threshold_factor ?? 1
    );
    const peaceStandingTarget = ceasefireThreshold + config.diplomacy.warPeaceStandingMargin;
    const wantsPeace =
      (state.player.diplomacy_enabled ?? 0) > 0 &&
      (warTurns >= config.diplomacy.maxWarTurns ||
        state.lastTurnPlanetsLost > 0 ||
        dip.standing >= peaceStandingTarget);
    return wantsPeace ? 'seeking_peace' : 'war';
  }

  // A war posture is not valid once the war treaty is gone.
  if (current === 'war' || current === 'seeking_peace') return 'neutral';

  if (
    dip.standing <= hostileThreshold(config) &&
    hasOffensiveAdvantage(state, dip.opponentId, config)
  ) {
    return 'hostile';
  }
  if (dip.standing >= friendlyThreshold(config)) return 'friendly';
  return 'neutral';
}

/**
 * Advance every pair's persistent diplomatic posture by one turn.
 * War transitions are immediate state facts; peaceful transitions require
 * several consecutive turns (hysteresis) so small standing swings do not
 * flip alliances and wars back and forth.
 */
export function advanceDiplomaticIntents(
  state: AiGameState,
  config: AiConfig
): DiplomaticIntentUpdate[] {
  const updates: DiplomaticIntentUpdate[] = [];
  for (const dip of state.diplomaticStates ?? []) {
    const current = dip.posture ?? 'neutral';
    const desired = desiredPosture(state, dip, config);
    const pendingTurns = dip.pendingPostureTurns ?? 0;
    const changedTurn = dip.postureChangedTurn ?? 0;

    if (desired === current) {
      updates.push({
        opponentId: dip.opponentId,
        posture: current,
        pendingPosture: undefined,
        pendingPostureTurns: 0,
        postureChangedTurn: changedTurn,
      });
      continue;
    }

    const immediate =
      (desired === 'war' && current !== 'seeking_peace') ||
      ((current === 'war' || current === 'seeking_peace') && desired === 'neutral');
    if (immediate) {
      updates.push({
        opponentId: dip.opponentId,
        posture: desired,
        pendingPosture: undefined,
        pendingPostureTurns: 0,
        postureChangedTurn: state.turn,
      });
      continue;
    }

    const nextPendingTurns = dip.pendingPosture === desired ? pendingTurns + 1 : 1;
    const requiredTurns = Math.max(1, config.diplomacy.postureHysteresisTurns);
    if (nextPendingTurns >= requiredTurns) {
      updates.push({
        opponentId: dip.opponentId,
        posture: desired,
        pendingPosture: undefined,
        pendingPostureTurns: 0,
        postureChangedTurn: state.turn,
      });
    } else {
      updates.push({
        opponentId: dip.opponentId,
        posture: current,
        pendingPosture: desired,
        pendingPostureTurns: nextPendingTurns,
        postureChangedTurn: changedTurn,
      });
    }
  }
  return updates;
}
