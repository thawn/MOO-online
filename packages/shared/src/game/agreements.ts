import type { Planet } from '../types/planet.js';
import type { Star } from '../types/star.js';
import { starDistance } from './shipMovement.js';

/**
 * Agreement distance multiplier: base value decays once per travel turn using
 * the fastest FTL drive of either partner and the nearest partner planet.
 * Returns null when the partner has no planet with a known star.
 */
export function computeAgreementFactor(
  sourceStarId: number,
  sourceStar: Star,
  partnerPlanets: Planet[],
  starsById: Map<number, Star>,
  fastestFtlSpeed: number,
  base: number,
  decay: number,
  minimum: number,
  multiplier = 1
): number | null {
  let nearestDistance = Infinity;
  for (const partnerPlanet of partnerPlanets) {
    const partnerStar = starsById.get(partnerPlanet.star_id);
    if (!partnerStar) continue;
    const distance =
      sourceStarId === partnerPlanet.star_id ? 0 : starDistance(sourceStar, partnerStar);
    nearestDistance = Math.min(nearestDistance, distance);
  }
  if (!Number.isFinite(nearestDistance)) return null;

  const travelTurns =
    nearestDistance === 0
      ? 0
      : fastestFtlSpeed > 0
        ? Math.ceil(nearestDistance / fastestFtlSpeed)
        : Infinity;
  return Math.max(minimum, base * multiplier * Math.pow(decay, travelTurns));
}
