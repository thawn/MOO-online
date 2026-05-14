import type { PlanetWithStats } from '@mooo/shared';

/**
 * Given the current list of planets for a star system and the currently
 * selected planet, return the fresh version of the selected planet from the
 * list (matched by id), or the original value if no match is found.
 *
 * This is used to keep `selectedPlanet` in sync after the game store updates
 * (e.g. after end turn) without losing the selection.
 */
export function syncSelectedPlanet(
  starPlanets: PlanetWithStats[],
  selectedPlanet: PlanetWithStats | null,
): PlanetWithStats | null {
  if (selectedPlanet === null) return null;
  return starPlanets.find((p) => p.id === selectedPlanet.id) ?? selectedPlanet;
}
