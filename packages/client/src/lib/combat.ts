import type { Ship, Star, PlayerPublic, Fleet, ShipDesign, ShipComponent } from '@mooo/shared';
import {
  designHasFTL,
  designHasTroopPods,
  computeFleetTroops,
  isWithinInterceptRange,
  estimateEtaTurns,
} from '@mooo/shared';

/** Compute enemy ships in transit that are within interception range. */
export function computeInterceptTargets(
  interceptingShipId: number | null,
  ownShips: Ship[],
  detectedShips: Ship[],
  fleets: Fleet[] | null,
  stars: Star[],
  currentPlayerId: number,
  detectionRange: number,
  shipDetectionRange: number,
): Ship[] {
  if (interceptingShipId == null) return [];
  const interceptor = ownShips.find((s) => s.id === interceptingShipId);
  if (!interceptor) return [];
  const ownShipIds = new Set(ownShips.map((s) => s.id));
  return detectedShips.filter((target) => {
    if (target.location_type !== 'transit') return false;
    if (ownShipIds.has(target.id)) return false;
    if (target.owner_id === currentPlayerId) return false;
    if (target.fleet_id != null && fleets?.some((f) => f.owner_id === currentPlayerId && f.id === target.fleet_id)) return false;
    if (!isWithinInterceptRange(interceptor, target, stars, detectionRange, shipDetectionRange)) return false;
    return true;
  });
}

/** Compute ETA for an enemy ship in transit. */
export function computeEnemyShipEta(
  ship: Ship,
  stars: Star[],
  opponents: PlayerPublic[],
  speciesFtlSpeeds: Record<string, number>,
): number | null {
  if (ship.location_type !== 'transit' || ship.dest_star_id == null) return null;
  const opponent = opponents.find((o) => o.id === ship.owner_id);
  const species = opponent?.species ?? '';
  const ftlSpeed = species ? (speciesFtlSpeeds[species] ?? 0) : 0;
  if (!ftlSpeed) return null;
  const originStar = stars.find((s) => s.id === ship.location_id);
  const destStar = stars.find((s) => s.id === ship.dest_star_id);
  if (!originStar || !destStar) return null;
  return estimateEtaTurns(ship, originStar, destStar, ftlSpeed);
}

/** Compute troop count for selected ships. */
export function computeSelectedTroopCountFn(
  planetId: number,
  invadeCounts: Record<number, number>,
  troopPodShipsNotOnSelectedPlanet: Ship[],
  shipComponents: ShipComponent[],
): number {
  const count = invadeCounts[planetId] ?? 1;
  const selected = troopPodShipsNotOnSelectedPlanet.slice(0, count);
  return computeFleetTroops(selected, shipComponents);
}
