import { TREATY_THRESHOLDS } from '../config/generatedConstants.js';
import type { Player } from '../types/player.js';
import type { TreatyType } from '../types/api.js';

/** Whether a player may initiate peaceful diplomatic actions. */
export function canInitiateDiplomacy(player: Pick<Player, 'diplomacy_enabled'>): boolean {
  return (player.diplomacy_enabled ?? 0) > 0;
}

/** Positive treaty thresholds are reduced by the Sociology factor. */
export function applyTreatyThresholdFactor(baseThreshold: number, factor = 1): number {
  const safeFactor = Number.isFinite(factor) && factor > 0 ? factor : 1;
  if (baseThreshold <= 0) return baseThreshold;
  return Math.round(baseThreshold * safeFactor * 100) / 100;
}

export function getEffectiveTreatyThreshold(treatyType: TreatyType, factor = 1): number {
  return applyTreatyThresholdFactor(TREATY_THRESHOLDS[treatyType], factor);
}

export function getPlayerTreatyThresholdFactor(
  player: Pick<Player, 'treaty_threshold_factor'>
): number {
  const factor = player.treaty_threshold_factor;
  return typeof factor === 'number' && Number.isFinite(factor) && factor > 0 ? factor : 1;
}

export function getPlayerTradeRevenueFactor(player: Pick<Player, 'trade_revenue_factor'>): number {
  const factor = player.trade_revenue_factor;
  return typeof factor === 'number' && Number.isFinite(factor) && factor > 0 ? factor : 1;
}

export function getPlayerJointResearchFactor(
  player: Pick<Player, 'joint_research_factor'>
): number {
  const factor = player.joint_research_factor;
  return typeof factor === 'number' && Number.isFinite(factor) && factor > 0 ? factor : 1;
}
