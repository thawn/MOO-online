import type { Planet } from '../types/planet.js';
import type { Player } from '../types/player.js';
import type { Ship, ShipDesign, ShipComponent, ShipHullSize } from '../types/ship.js';
import { calculatePlanetStats, type PlanetSpecialBonus } from './planetStats.js';
import { computeShipUpkeep, SHIP_UPKEEP_CONFIG } from './shipUpkeep.js';

/**
 * Compute credits earned per turn from a single planet's GDP.
 * Formula: planetGDP × player.credits_per_gdp × techBonus('credits_per_gdp')
 */
export function computeCreditGeneration(
  planet: Planet,
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonuses?: Record<string, number>,
): number {
  const stats = calculatePlanetStats(planet, player, planetSpecials, techBonuses);
  const creditRate = player.credits_per_gdp;
  const creditBonus = techBonuses?.['credits_per_gdp'] ?? 1;
  return stats.current_gdp * creditRate * creditBonus;
}

/**
 * Compute total credits earned across all owned planets.
 */
export function computeTotalCreditGeneration(
  planets: Planet[],
  player: Player,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
  techBonuses?: Record<string, number>,
): number {
  let total = 0;
  for (const planet of planets) {
    total += computeCreditGeneration(planet, player, planetSpecials, techBonuses);
  }
  return total;
}

/**
 * Compute total ship upkeep for all ships owned by a player.
 * Determines location tier from ship location vs planet/star ownership.
 *
 * @param ships          Ships owned by the player (with design attached).
 * @param ownedPlanetIds Set of planet IDs owned by this player.
 * @param ownedStarIds   Set of star IDs with at least one planet owned by this player.
 * @param opponentStarIds Set of star IDs with at least one planet owned by an opponent.
 * @param hullConfigs    Hull size configs.
 * @param componentConfigs Component configs.
 * @returns Total upkeep cost in credits.
 */
export function computeTotalUpkeep(
  ships: (Ship & { design?: ShipDesign })[],
  ownedPlanetIds: Set<number>,
  ownedStarIds: Set<number>,
  opponentStarIds: Set<number>,
  hullConfigs: ShipHullSize[],
  componentConfigs: ShipComponent[],
): number {
  let total = 0;
  for (const ship of ships) {
    let isOwnStar = false;
    let isNeutralStar = false;
    let isTransit = ship.location_type === 'transit';

    if (ship.location_type === 'planet') {
      isOwnStar = ownedPlanetIds.has(ship.location_id);
      isNeutralStar = !isOwnStar;
    } else if (ship.location_type === 'star') {
      isOwnStar = ownedStarIds.has(ship.location_id);
      if (!isOwnStar && !opponentStarIds.has(ship.location_id)) {
        isNeutralStar = true;
      }
    }

    total += computeShipUpkeep(
      ship,
      isOwnStar,
      isNeutralStar,
      isTransit,
      ship.is_blockading,
      hullConfigs,
      componentConfigs,
    );
  }
  return total;
}

/**
 * Determine which star systems to add trade goods to, when the player
 * is credit-deficient. Picks stars with highest ship output (PP/turn) first,
 * adding trade goods until the credit income covers the shortfall.
 *
 * Each trade goods produces credits worth 2 PP → 1 credit per turn, so effectively
 * 0.5 credits per PP consumed. We need enough trade goods so that
 * `goods × available_pp_per_goods × 0.5 >= shortfall`.
 * Simplified: we add one trade goods to the star with highest output first.
 *
 * @param shortfall           Credits still needed (upkeep - generation).
 * @param planetSpecials      Planet special bonuses list.
 * @param planetsByStar       Map from star_id → owned planets at that star.
 * @param player              The player.
 * @param techBonuses         Tech bonus multipliers.
 * @param existingGoods  Set of star IDs that already have trade goods.
 * @param starsById           Star ID → star position lookup (for error handling).
 * @returns Star IDs to add trade goods to.
 */
export function computeAutoTradeGoodsStars(
  shortfall: number,
  planetsByStar: Map<number, Planet[]>,
  player: Player,
  techBonuses?: Record<string, number>,
  planetSpecials?: ReadonlyArray<PlanetSpecialBonus>,
  existingGenerators?: Set<number>,
): number[] {
  if (shortfall <= 0) return [];

  // Compute ship output per star (PP/turn from shipResources sliders)
  const starOutputs: Array<{ starId: number; pp: number }> = [];
  for (const [starId, planets] of planetsByStar) {
    let pp = 0;
    for (const planet of planets) {
      const stats = calculatePlanetStats(planet, player, planetSpecials ?? [], techBonuses);
      pp += ((planet.shipResources ?? 0) / 100) * stats.current_gdp;
    }
    if (pp > 0) {
      starOutputs.push({ starId, pp });
    }
  }

  // Sort descending by PP output
  starOutputs.sort((a, b) => b.pp - a.pp);

  // Each trade goods at a star consumes 2 PP per credit per turn.
  // Trade goods never completes, producing credits continuously.
  // We add trade goods until we cover the shortfall.
  const creditsPerPP = 1 / SHIP_UPKEEP_CONFIG.CREDIT_PPCOST_PER_CREDIT; // 0.5 credits per PP
  const result: number[] = [];
  let covered = 0;

  for (const { starId, pp } of starOutputs) {
    if (existingGenerators?.has(starId)) continue;
    if (covered >= shortfall) break;

    // This trade goods will consume up to `pp` production points per turn,
    // producing pp × creditsPerPP credits.
    const creditGain = pp * creditsPerPP;
    result.push(starId);
    covered += creditGain;
  }

  return result;
}

/**
 * Compute per-star ship output (PP/turn) from owned planets.
 * Used by both emergency funding and trade goods placement.
 */
export function computeStarShipOutputs(
  planetsByStar: Map<number, Planet[]>,
  player: Player,
  techBonuses: Record<string, number>,
  planetSpecials: ReadonlyArray<PlanetSpecialBonus>,
): Array<{ starId: number; pp: number }> {
  const outputs: Array<{ starId: number; pp: number }> = [];
  for (const [starId, planets] of planetsByStar) {
    let pp = 0;
    for (const planet of planets) {
      const stats = calculatePlanetStats(planet, player, planetSpecials, techBonuses);
      pp += ((planet.shipResources ?? 0) / 100) * stats.current_gdp;
    }
    if (pp > 0) {
      outputs.push({ starId, pp });
    }
  }
  return outputs;
}

/**
 * Result of trade goods PP consumption simulation.
 */
export interface TradeGoodsResult {
  /** Total credits generated across all trade goods items. */
  creditsGenerated: number;
  /** Total PP consumed across all trade goods items. */
  totalPpConsumed: number;
  /** PP consumed per item, in same order as input items. */
  ppPerItem: number[];
}

/**
 * Result of PP breakdown computation.
 */
export interface PpBreakdown {
  /** Total available production points. */
  totalPp: number;
  /** PP consumed by emergency funding (PP→credits conversion). */
  emergencyFundingPp: number;
  /** PP consumed by trade goods items. */
  tradeGoodsPp: number;
  /** Credits generated by trade goods items. */
  tradeGoodsCredits: number;
  /** PP remaining for ship production. */
  shipPp: number;
}

/**
 * Simulate trade goods PP consumption for a set of trade goods queue items.
 * Each item converts up to 10 credits per turn at 2 PP per credit. Items are
 * processed in order, consuming PP greedily. Matches server logic in nextTurn.ts.
 */
export function computeTradeGoodsPP(
  tradeGoodsCount: number,
  availablePp: number,
): TradeGoodsResult {
  const result: TradeGoodsResult = {
    creditsGenerated: 0,
    totalPpConsumed: 0,
    ppPerItem: [],
  };
  const ppPerCredit = SHIP_UPKEEP_CONFIG.CREDIT_PPCOST_PER_CREDIT;
  let remaining = availablePp;

  for (let i = 0; i < tradeGoodsCount; i++) {
    if (remaining < ppPerCredit) {
      result.ppPerItem.push(0);
      result.creditsGenerated += 0;
      result.totalPpConsumed += 0;
      continue;
    }
    const creditsFromTG = Math.floor(remaining / ppPerCredit);
    if (creditsFromTG <= 0) {
      result.ppPerItem.push(0);
      continue;
    }
    const ppConsumed = creditsFromTG * ppPerCredit;
    remaining -= ppConsumed;
    result.ppPerItem.push(ppConsumed);
    result.creditsGenerated += creditsFromTG;
    result.totalPpConsumed += ppConsumed;
    if (remaining < ppPerCredit) break;
  }

  return result;
}

/**
   * Compute how PP at a star system is allocated across consumers.
   * Order: emergency funding first, then trade goods (consumes all remaining PP),
   * then ships get whatever is left.
   */
export function computePpBreakdown(
  totalPp: number,
  emergencyFundingPp: number,
  tradeGoodsCount: number,
): PpBreakdown {
  const emergencyUsed = Math.min(emergencyFundingPp, totalPp);
  const afterEmergency = Math.max(0, totalPp - emergencyUsed);
  const tgResult = computeTradeGoodsPP(tradeGoodsCount, afterEmergency);
  const shipRemaining = Math.max(0, afterEmergency - tgResult.totalPpConsumed);

  return {
    totalPp,
    emergencyFundingPp: emergencyUsed,
    tradeGoodsPp: tgResult.totalPpConsumed,
    tradeGoodsCredits: tgResult.creditsGenerated,
    shipPp: shipRemaining,
  };
}

/**
  * Convert available PP into emergency funding credits to cover a shortfall.
  * Consumes PP at 2:1 ratio (2 PP = 1 credit), greedily across all stars.
  *
  * @param shortfall  Credits still needed (upkeep - generation).
  * @param starOutputs  Array of star IDs with available PP.
  * @returns Object with total credits generated and per-star PP consumption.
  */
export function computeEmergencyFunding(
  shortfall: number,
  starOutputs: Array<{ starId: number; pp: number }>,
): { creditsGenerated: number; starPpConsumed: Map<number, number> } {
  if (shortfall <= 0) {
    return { creditsGenerated: 0, starPpConsumed: new Map() };
  }

  const ppCostPerCredit = SHIP_UPKEEP_CONFIG.CREDIT_PPCOST_PER_CREDIT;
  const starPpConsumed = new Map<number, number>();
  let remaining = shortfall;

  // Sort descending by PP so we consume from most productive stars first
  const sorted = [...starOutputs].sort((a, b) => b.pp - a.pp);

  for (const { starId, pp } of sorted) {
    if (remaining <= 0) break;
    const ppNeeded = Math.ceil(remaining) * ppCostPerCredit;
    const ppToConsume = Math.min(pp, ppNeeded);
    const creditsFromStar = Math.floor(ppToConsume / ppCostPerCredit);
    if (creditsFromStar > 0) {
      starPpConsumed.set(starId, ppToConsume);
      remaining -= creditsFromStar;
    }
  }

  const creditsGenerated = shortfall - remaining;
  return { creditsGenerated, starPpConsumed };
}
