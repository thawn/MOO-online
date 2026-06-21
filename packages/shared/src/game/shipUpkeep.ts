import type { Ship, ShipDesign, ShipComponent, ShipHullSize } from '../types/ship.js';
import { computeShipCost } from '../config/shipComponents.js';

/** Cost tiers for ship upkeep based on ship location. */
export const SHIP_UPKEEP_CONFIG = {
  /** Fraction of production cost charged per turn (before multipliers). */
  BASE_RATE: 0.05,
  /** Multiplier: ship at own planet or own star. */
  MULTIPLIER_OWN: 0.5,
  /** Multiplier: ship in transit or at unoccupied (no-owner) star. */
  MULTIPLIER_TRANSIT: 1,
  /** Multiplier: ship at opponent's star system. */
  MULTIPLIER_OPPONENT: 2,
  /** Additional multiplier when blockading/defending. */
  MULTIPLIER_BLOCKADING: 2,
  /** Credits generated per 2 PP spent by trade goods. */
  CREDIT_PPCOST_PER_CREDIT: 2,
  /** Credits-to-PP conversion ratio: 1 credit = X PP. */
  CREDIT_TO_PP_RATIO: 0.5,
};

/**
 * Compute the per-turn credit upkeep cost for a single ship.
 *
 * Base = 5% of total production cost.
 * Multipliers:
 *   - own location: 0.5x
 *   - transit / unoccupied star: 1x
 *   - opponent star: 2x
 *   - blockading / defending (is_blockading): additional 2x
 *
 * @param ship        The ship to compute upkeep for.
 * @param design      The ship's design (must have hull_size + components).
 * @param isOwnStar   True when the ship is in a star system owned by its owner.
 * @param isTransit   True when the ship is in FTL transit.
 * @param isBlockading True when the ship's is_blockading flag is set.
 * @param hullConfigs Hull configs from DB.
 * @param componentConfigs Component configs from DB.
 * @returns Upkeep cost in credits.
 */
export function computeShipUpkeep(
  ship: Ship & { design?: ShipDesign },
  isOwnStar: boolean,
  isTransit: boolean,
  isBlockading: boolean,
  hullConfigs: ShipHullSize[],
  componentConfigs: ShipComponent[],
): number {
  const design = ship.design;
  if (!design) return 0;

  const productionCost = computeShipCost(
    design.hull_size,
    design.components,
    hullConfigs,
    componentConfigs,
  );
  if (productionCost <= 0) return 0;

  const baseUpkeep = SHIP_UPKEEP_CONFIG.BASE_RATE * productionCost;

  let multiplier = SHIP_UPKEEP_CONFIG.MULTIPLIER_TRANSIT;
  if (isTransit) {
    multiplier = SHIP_UPKEEP_CONFIG.MULTIPLIER_TRANSIT;
  } else if (isOwnStar) {
    multiplier = SHIP_UPKEEP_CONFIG.MULTIPLIER_OWN;
  } else {
    multiplier = SHIP_UPKEEP_CONFIG.MULTIPLIER_OPPONENT;
  }

  if (isBlockading) {
    multiplier *= SHIP_UPKEEP_CONFIG.MULTIPLIER_BLOCKADING;
  }

  return baseUpkeep * multiplier;
}

/**
 * Compute the upkeep factor (multiplier) and human-readable reason for a ship.
 *
 * @param isOwnStar    True when the ship is in a star system owned by its owner.
 * @param isTransit    True when the ship is in FTL transit.
 * @param isBlockading True when the ship's is_blockading flag is set.
 * @returns Object with factor (multiplier) and reason string.
 */
export function computeShipUpkeepFactor(
  isOwnStar: boolean,
  isTransit: boolean,
  isBlockading: boolean,
): { factor: number; reason: string } {
  let factor = SHIP_UPKEEP_CONFIG.MULTIPLIER_TRANSIT;
  let reason: string;

  if (isTransit) {
    factor = SHIP_UPKEEP_CONFIG.MULTIPLIER_TRANSIT;
    reason = 'in transit';
  } else if (isOwnStar) {
    factor = SHIP_UPKEEP_CONFIG.MULTIPLIER_OWN;
    reason = 'at home';
  } else {
    factor = SHIP_UPKEEP_CONFIG.MULTIPLIER_OPPONENT;
    reason = 'enemy space';
  }

  if (isBlockading) {
    factor *= SHIP_UPKEEP_CONFIG.MULTIPLIER_BLOCKADING;
    reason += ' + blockading';
  }

  return { factor, reason };
}
