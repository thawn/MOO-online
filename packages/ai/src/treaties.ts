import { treatyAllowsCombat } from '@mooo/shared';
import type { TreatyType } from '@mooo/shared';
import { DEFAULT_AI_CONFIG, type AiConfig } from './config.js';
import type { AiAction, AiGameState } from './types.js';
import { getKnownOpponentIds, hasMilitaryAdvantageOver } from './military.js';
import { isArmedShip, type AiStateView } from './stateView.js';
import { isInitialExpansionComplete } from './expansion.js';
import { resolvePlanningContext, type AiPlanningContext } from './planningContext.js';

/** True when the AI is in direct hostile contact with a non-treaty-blocked opponent. */
type TreatyInput = AiGameState | AiStateView | AiPlanningContext;

function stateOf(input: TreatyInput): AiGameState {
  return 'state' in input && 'planetsById' in input ? input.state : (input as AiGameState);
}

export function hasHostileContact(
  state: TreatyInput,
  config: AiConfig = DEFAULT_AI_CONFIG
): boolean {
  const hostileDetected = stateOf(state).detectedEnemyShips.some(
    (ship) => !isTreatyBlockingAttack(state, ship.owner_id, config)
  );
  if (hostileDetected) return true;
  return stateOf(state).spottedEnemyShips.some(
    (ship) => !isTreatyBlockingAttack(state, ship.owner_id, config)
  );
}

/** True when the AI is at war or an opponent has attack orders targeting it. */
export function isUnderAttack(state: TreatyInput): boolean {
  const actual = stateOf(state);
  if (actual.warState === 'war') return true;
  return actual.diplomaticStates?.some((d) => d.underAttack) ?? false;
}

/** Offensive planning is unlocked after expansion completes, on contact, or under attack. */
export function isOffenseUnlocked(
  state: TreatyInput,
  config: AiConfig = DEFAULT_AI_CONFIG
): boolean {
  return (
    isInitialExpansionComplete(state, config) ||
    hasHostileContact(state, config) ||
    isUnderAttack(state)
  );
}

/** Get the AI's current treaty with an opponent, if any. */
export function getOpponentTreaty(state: TreatyInput, opponentId: number): TreatyType | undefined {
  return stateOf(state).diplomaticStates?.find((d) => d.opponentId === opponentId)?.treaty;
}

/** Multiplier applied to the offensive military ratio for a treaty type. */
export function getTreatyThresholdMultiplier(
  treaty: TreatyType | undefined,
  config: AiConfig = DEFAULT_AI_CONFIG
): number {
  if (!treaty || treatyAllowsCombat(treaty)) return 1;
  switch (treaty) {
    case 'ceasefire':
      return config.diplomacy.treatyThresholdMultiplier.ceasefire;
    case 'peace':
      return config.diplomacy.treatyThresholdMultiplier.peace;
    case 'non_aggression':
      return config.diplomacy.treatyThresholdMultiplier.non_aggression;
    case 'mutual_defense':
      return config.diplomacy.treatyThresholdMultiplier.mutual_defense;
    case 'alliance':
      return config.diplomacy.treatyThresholdMultiplier.alliance;
    default:
      return 1;
  }
}

/**
 * True when visible military strength clears the offensive threshold, ignoring
 * diplomatic posture. Treaties raise the required ratio.
 */
export function hasOffensiveAdvantage(
  state: TreatyInput,
  opponentId: number,
  config: AiConfig = DEFAULT_AI_CONFIG
): boolean {
  const actual = stateOf(state);
  const dipState = actual.diplomaticStates?.find((d) => d.opponentId === opponentId);
  if (dipState?.treatyLocked) return false;
  const treaty = getOpponentTreaty(state, opponentId);
  if (treaty && !treatyAllowsCombat(treaty)) {
    // Orbital defense alone cannot project force through a treaty — the AI
    // needs at least one armed ship before breaking a non-combat treaty.
    const hasArmedShip = actual.ships.some(
      (ship) => ship.owner_id === actual.player.id && isArmedShip(ship, actual.shipComponents)
    );
    if (!hasArmedShip) return false;
  }
  const treatyMultiplier = getTreatyThresholdMultiplier(treaty, config);
  const requiredRatio = config.military.offensiveMilitaryRatio * treatyMultiplier;
  return hasMilitaryAdvantageOver(state, opponentId, requiredRatio);
}

/**
 * True when the AI's diplomatic posture permits hostile action against an
 * opponent (engaging detected ships, declaring war). Does not check strength.
 * Legacy states without a persisted posture keep the old always-hostile behavior.
 */
export function isHostileOpponent(state: TreatyInput, opponentId: number): boolean {
  const actual = stateOf(state);
  const dipState = actual.diplomaticStates?.find((d) => d.opponentId === opponentId);
  if (dipState?.treatyLocked) return false;
  const posture = dipState?.posture;
  if (posture === undefined) return true;
  const atWar = getOpponentTreaty(state, opponentId) === 'war';
  return (
    posture === 'hostile' ||
    posture === 'war' ||
    (atWar && posture !== 'seeking_peace') ||
    dipState?.underAttack === true
  );
}

/**
 * True when the AI is diplomatically willing and militarily able to attack an
 * opponent. The AI only attacks hostile/war opponents; neutral and friendly
 * opponents are ignored until posture hysteresis promotes them to hostile.
 * Legacy states without a persisted posture keep the old strength-only check.
 */
export function canAttackOpponent(
  state: TreatyInput,
  opponentId: number,
  config: AiConfig = DEFAULT_AI_CONFIG
): boolean {
  if (!isHostileOpponent(state, opponentId)) return false;
  return hasOffensiveAdvantage(state, opponentId, config);
}

/**
 * True when a treaty currently prevents attacking an opponent because the
 * required military advantage has not been reached. Neutral opponents are not
 * treaty-blocked; targeting code also checks canAttackOpponent for posture.
 */
export function isTreatyBlockingAttack(
  state: TreatyInput,
  opponentId: number,
  config: AiConfig = DEFAULT_AI_CONFIG
): boolean {
  const actual = stateOf(state);
  const dipState = actual.diplomaticStates?.find((d) => d.opponentId === opponentId);
  if (dipState?.treatyLocked) return true;
  const treaty = getOpponentTreaty(state, opponentId);
  if (!treaty || treatyAllowsCombat(treaty)) return false;
  return !hasOffensiveAdvantage(state, opponentId, config);
}

/** Known opponents that pass the (treaty-adjusted) attack threshold. */
export function getOffensiveOpponentIds(
  state: TreatyInput,
  config: AiConfig = DEFAULT_AI_CONFIG
): Set<number> {
  const result = new Set<number>();
  if (!isOffenseUnlocked(state, config)) return result;
  for (const opponentId of getKnownOpponentIds(state)) {
    if (canAttackOpponent(state, opponentId, config)) {
      result.add(opponentId);
    }
  }
  return result;
}

/** Opponents whose non-combat treaty currently blocks offensive actions. */
export function getTreatyBlockedOpponentIds(
  state: TreatyInput,
  config: AiConfig = DEFAULT_AI_CONFIG
): Set<number> {
  const result = new Set<number>();
  for (const dipState of stateOf(state).diplomaticStates ?? []) {
    if (isTreatyBlockingAttack(state, dipState.opponentId, config)) {
      result.add(dipState.opponentId);
    }
  }
  return result;
}

function hasVisibleAttackTarget(state: TreatyInput, opponentId: number): boolean {
  const actual = stateOf(state);
  for (const planet of Object.values(actual.exploredPlanets)) {
    if (planet.owner_id === opponentId) return true;
  }
  for (const planet of Object.values(actual.planets)) {
    if (planet.owner_id === opponentId) return true;
  }
  for (const ship of actual.detectedEnemyShips) {
    if (ship.owner_id === opponentId) return true;
  }
  for (const ship of actual.spottedEnemyShips) {
    if (ship.owner_id === opponentId) return true;
  }
  return false;
}

/**
 * Treaty partners that the AI is strong enough to attack and has a visible
 * target against, so it should break the treaty before attacking.
 */
export function getTreatyBreakTargets(
  state: TreatyInput,
  config: AiConfig = DEFAULT_AI_CONFIG
): number[] {
  const targets: number[] = [];
  if (!isOffenseUnlocked(state, config)) return targets;
  const context = resolvePlanningContext(state, config);
  for (const dipState of stateOf(state).diplomaticStates ?? []) {
    const { opponentId, treaty } = dipState;
    if (!treaty || treatyAllowsCombat(treaty)) continue;
    if (!canAttackOpponent(context, opponentId, config)) continue;
    if (!hasVisibleAttackTarget(context, opponentId)) continue;
    if (!dipState.underAttack && !context.evaluateCampaign(opponentId).approved) {
      continue;
    }
    targets.push(opponentId);
  }
  return targets;
}

/** Break-treaty actions that must run before offensive ship actions. */
export function getOffensiveTreatyBreakActions(
  state: TreatyInput,
  config: AiConfig = DEFAULT_AI_CONFIG
): AiAction[] {
  return getTreatyBreakTargets(state, config).map((opponentId) => {
    const treaty = stateOf(state).diplomaticStates?.find(
      (d) => d.opponentId === opponentId
    )?.treaty;
    return {
      type: 'breakTreaty',
      opponentId,
      treatyType: treaty as import('@mooo/shared').TreatyType,
    };
  });
}

/**
 * Formal war declarations against opponents the AI is ready to attack. Emitted
 * before offensive ship actions; skipped when already at war or when only
 * orbital defense exists (no armed ship to project force).
 */
export function getOffensiveWarDeclarationActions(
  state: TreatyInput,
  config: AiConfig = DEFAULT_AI_CONFIG
): AiAction[] {
  if (!isOffenseUnlocked(state, config)) return [];
  const actual = stateOf(state);
  const hasArmedShip = actual.ships.some(
    (ship) => ship.owner_id === actual.player.id && isArmedShip(ship, actual.shipComponents)
  );
  if (!hasArmedShip) return [];

  const context = resolvePlanningContext(state, config);
  const actions: AiAction[] = [];
  for (const opponentId of getOffensiveOpponentIds(context, config)) {
    if (getOpponentTreaty(state, opponentId) === 'war') continue;
    const dip = actual.diplomaticStates?.find((d) => d.opponentId === opponentId);
    if (dip?.underAttack) {
      actions.push({
        type: 'offerTreaty',
        opponentId,
        treatyType: 'war',
      });
      continue;
    }
    const campaign = context.evaluateCampaign(opponentId);
    if (!campaign.approved) continue;
    actions.push({
      type: 'offerTreaty',
      opponentId,
      treatyType: 'war',
      attackTargets: campaign.planets.map((planet) => ({
        planetId: planet.planetId,
        starId: planet.starId,
        origin: 'initial' as const,
        addedTurn: actual.turn,
      })),
    });
  }
  return actions;
}
