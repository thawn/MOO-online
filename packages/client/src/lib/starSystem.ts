import type { PlanetWithStats, Ship, ShipComponent, Star } from '@mooo/shared';
import {
  starDistance,
  formatKpc,
  computeReachableStars,
  getBlockadingPlayerIds,
} from '@mooo/shared';

/** Compute the set of star IDs that have at least one explored or owned planet. */
export function computeExploredStarIds(
  ownedPlanets: PlanetWithStats[],
  exploredPlanets: PlanetWithStats[]
): Set<number> {
  return new Set([...ownedPlanets, ...exploredPlanets].map((p) => p.star_id));
}

/** Compute sorted planets in a given star system. */
export function computeStarPlanets(
  selectedStar: number | null,
  ownedPlanets: PlanetWithStats[],
  exploredPlanets: PlanetWithStats[]
): PlanetWithStats[] {
  if (selectedStar === null) return [];
  return [...ownedPlanets, ...exploredPlanets]
    .filter((p) => p.star_id === selectedStar)
    .sort((a, b) => a.id - b.id);
}

/** Compute the effective star for sidebar display: hovered dest in move/deployment mode, otherwise selected star. */
export function computeSidebarStar(
  movingShipId: number | null,
  deploymentSourceStarId: number | null,
  hoverDestStar: number | null,
  selectedStar: number | null
): number | null {
  if (movingShipId != null || deploymentSourceStarId != null) {
    return hoverDestStar ?? selectedStar;
  }
  return selectedStar;
}

/** Compute set of star IDs owned by the current player. */
export function computeOwnedStarIds(ownedPlanets: PlanetWithStats[]): Set<number> {
  return new Set(ownedPlanets.map((p) => p.star_id));
}

/** Compute reachable star IDs from player territory. */
export function computeReachableStarIdsForPlayer(
  stars: Star[],
  ownedStarIds: Set<number>,
  maxShipRange: number,
  detectedShips: Ship[],
  currentPlayerId: number,
  componentConfigs: readonly ShipComponent[] = []
): Set<number> {
  if (!maxShipRange || !stars.length) return new Set<number>();
  const ownedArr = [...ownedStarIds];
  const excluded = new Set(
    ownedArr.filter((starId) => {
      const blockaders = getBlockadingPlayerIds(detectedShips, starId, [...componentConfigs]);
      blockaders.delete(currentPlayerId);
      return blockaders.size > 0;
    })
  );
  return computeReachableStars(stars, ownedArr, maxShipRange, excluded);
}

/** Compute formatted distance to nearest owned star system. */
export function computeNearestOwnedDistStr(
  selectedStarData: Star | null,
  ownedStarIds: Set<number>,
  stars: Star[],
  galaxyScale: number
): string | null {
  if (selectedStarData === null) return null;
  if (ownedStarIds.has(selectedStarData.id)) return null;
  const ownedStars = stars.filter((s) => ownedStarIds.has(s.id));
  if (ownedStars.length === 0) return null;
  let minDist = Infinity;
  for (const star of ownedStars) {
    const d = starDistance(selectedStarData, star);
    if (d < minDist) minDist = d;
  }
  return minDist === Infinity ? null : formatKpc(minDist, galaxyScale);
}
