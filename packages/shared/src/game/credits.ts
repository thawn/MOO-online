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
  const creditRate = player.credits_per_gdp ?? 0.2;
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
 * @param hullConfigs    Hull size configs.
 * @param componentConfigs Component configs.
 * @returns Total upkeep cost in credits.
 */
export function computeTotalUpkeep(
  ships: (Ship & { design?: ShipDesign })[],
  ownedPlanetIds: Set<number>,
  ownedStarIds: Set<number>,
  hullConfigs: ShipHullSize[],
  componentConfigs: ShipComponent[],
): number {
  let total = 0;
  for (const ship of ships) {
    let isOwnStar = false;
    let isTransit = ship.location_type === 'transit';

    if (ship.location_type === 'planet') {
      isOwnStar = ownedPlanetIds.has(ship.location_id);
    } else if (ship.location_type === 'star') {
      isOwnStar = ownedStarIds.has(ship.location_id);
    }

    total += computeShipUpkeep(
      ship,
      isOwnStar,
      isTransit,
      ship.is_blockading,
      hullConfigs,
      componentConfigs,
    );
  }
  return total;
}

/**
 * Determine which star systems to add credit generators to, when the player
 * is credit-deficient. Picks stars with highest ship output (PP/turn) first,
 * adding generators until the credit income covers the shortfall.
 *
 * Each generator produces credits worth 2 PP → 1 credit per turn, so effectively
 * 0.5 credits per PP consumed. We need enough generators so that
 * `generators × available_pp_per_gen × 0.5 >= shortfall`.
 * Simplified: we add one generator to the star with highest output first.
 *
 * @param shortfall           Credits still needed (upkeep - generation).
 * @param planetSpecials      Planet special bonuses list.
 * @param planetsByStar       Map from star_id → owned planets at that star.
 * @param player              The player.
 * @param techBonuses         Tech bonus multipliers.
 * @param existingGenerators  Set of star IDs that already have a credit generator.
 * @param starsById           Star ID → star position lookup (for error handling).
 * @returns Star IDs to add generators to.
 */
export function computeAutoCreditGeneratorStars(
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

  // Each generator at a star consumes 2 PP per credit per turn.
  // A generator never completes, producing credits continuously.
  // We add generators until we cover the shortfall.
  const creditsPerPP = 1 / SHIP_UPKEEP_CONFIG.CREDIT_PPCOST_PER_CREDIT; // 0.5 credits per PP
  const result: number[] = [];
  let covered = 0;

  for (const { starId, pp } of starOutputs) {
    if (existingGenerators?.has(starId)) continue;
    if (covered >= shortfall) break;

    // This generator will consume up to `pp` production points per turn,
    // producing pp × creditsPerPP credits.
    const creditGain = pp * creditsPerPP;
    result.push(starId);
    covered += creditGain;
  }

  return result;
}
