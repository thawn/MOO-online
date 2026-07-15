import type {
  Ship,
  PlanetWithStats,
  ShipDesign,
  Player,
  PlayerPublic,
  ShipComponent,
} from '@mooo/shared';
import {
  designHasColonyBase,
  designColonyPodPop,
  designHasTroopPods,
  designHasFTL,
  computeShipAttack,
} from '@mooo/shared';

/**
 * Build a lookup map from an array of objects with an `id` property.
 *
 * @example
 * const starById = byId(stars);
 * starById.get(42); // Star with id 42
 */
export function byId<T extends { id: number }>(items: readonly T[]): Map<number, T> {
  return new Map(items.map((item) => [item.id, item]));
}

/**
 * Resolve the star ID a ship is currently at.
 * - `'star'` → `ship.location_id`
 * - `'planet'` → star ID of the planet (looked up from the provided planets)
 * - `'transit'` → `null`
 */
export function resolveShipStarId(ship: Ship, planets: PlanetWithStats[]): number | null {
  if (ship.location_type === 'star') return ship.location_id;
  if (ship.location_type === 'planet') {
    const planet = planets.find((p) => p.id === ship.location_id);
    return planet?.star_id ?? null;
  }
  return null;
}

/**
 * Find all own ships present at a given star system (both star-level and
 * orbiting planets within that system).
 */
export function findShipsAtStar(ships: Ship[], starId: number, planets: PlanetWithStats[]): Ship[] {
  const planetIdsAtStar = new Set(planets.filter((p) => p.star_id === starId).map((p) => p.id));
  return ships.filter((s) => {
    if (s.location_type === 'star') return s.location_id === starId;
    if (s.location_type === 'planet') return planetIdsAtStar.has(s.location_id);
    return false;
  });
}

/**
 * Get the ships at a star (not in transit, not orbiting planets).
 */
export function findShipsAtStarLevel(ships: Ship[], starId: number): Ship[] {
  return ships.filter((s) => s.location_type === 'star' && s.location_id === starId);
}

/**
 * Get the ships orbiting any planet within a star system.
 */
export function findShipsOrbitingPlanets(
  ships: Ship[],
  starId: number,
  planets: PlanetWithStats[]
): Ship[] {
  const planetIdsAtStar = new Set(planets.filter((p) => p.star_id === starId).map((p) => p.id));
  return ships.filter((s) => s.location_type === 'planet' && planetIdsAtStar.has(s.location_id));
}

// ── Player lookups ─────────────────────────────────────────────────────────────

/** Build a map of player id → name from current player + opponents. */
export function buildPlayerNameMap(
  player: Player,
  opponents: PlayerPublic[]
): Record<number, string> {
  const map: Record<number, string> = { [player.id]: player.name };
  opponents.forEach((o) => {
    map[o.id] = o.name;
  });
  return map;
}

/** Map player id -> empire color. */
export function computePlayerColors(
  currentPlayerData: Player | null,
  opponents: PlayerPublic[]
): Record<number, string> {
  const map: Record<number, string> = {};
  if (currentPlayerData) map[currentPlayerData.id] = currentPlayerData.color;
  for (const opp of opponents) map[opp.id] = opp.color;
  return map;
}

// ── Ship filtering at star ─────────────────────────────────────────────────────

/** Find the first own colony ship at the selected star (prefer non-FTL). */
export function computeColonyShipAtStar(
  selectedStar: number | null,
  ownedPlanets: PlanetWithStats[],
  exploredPlanets: PlanetWithStats[],
  ownShips: Ship[]
): Ship | null {
  if (selectedStar === null) return null;
  const allPlanets = [...ownedPlanets, ...exploredPlanets];
  const planetsById = new Map(allPlanets.map((p) => [p.id, p]));
  const candidates = ownShips
    .filter((s) => {
      if (!(s.location_type === 'star' || s.location_type === 'planet')) return false;
      const shipStarId =
        s.location_type === 'planet'
          ? (planetsById.get(s.location_id)?.star_id ?? null)
          : s.location_id;
      if (!s.design || !designHasColonyBase(s.design)) return false;
      return shipStarId === selectedStar;
    })
    .sort((a, b) => (designHasFTL(a.design!) ? 1 : 0) - (designHasFTL(b.design!) ? 1 : 0));
  return candidates[0] ?? null;
}

/** Find colony pod ships at the selected star. */
export function computeColonyPodShipsAtStar(
  selectedStar: number | null,
  ownedPlanets: PlanetWithStats[],
  exploredPlanets: PlanetWithStats[],
  ownShips: Ship[],
  shipDesigns: ShipDesign[],
  shipComponents: ShipComponent[]
): Ship[] {
  if (selectedStar === null) return [];
  const allPlanets = [...ownedPlanets, ...exploredPlanets];
  const planetsById = new Map(allPlanets.map((p) => [p.id, p]));
  const designIds = new Map(shipDesigns.map((d) => [d.id, d]));
  return ownShips
    .filter((s) => {
      if (!(s.location_type === 'star' || s.location_type === 'planet')) return false;
      const shipStarId =
        s.location_type === 'planet'
          ? (planetsById.get(s.location_id)?.star_id ?? null)
          : s.location_id;
      if (shipStarId !== selectedStar) return false;
      const design = s.design ?? designIds.get(s.design_id);
      return !!design && designColonyPodPop(design, shipComponents) > 0;
    })
    .sort((a, b) => {
      const aDesign = a.design ?? designIds.get(a.design_id);
      const bDesign = b.design ?? designIds.get(b.design_id);
      return (
        (aDesign && designHasFTL(aDesign) ? 1 : 0) - (bDesign && designHasFTL(bDesign) ? 1 : 0)
      );
    });
}

/** Find troop pod ships at the selected star. */
export function computeTroopPodShipsAtStar(
  selectedStar: number | null,
  ownedPlanets: PlanetWithStats[],
  exploredPlanets: PlanetWithStats[],
  ownShips: Ship[],
  shipDesigns: ShipDesign[]
): Ship[] {
  if (selectedStar === null) return [];
  const allPlanets = [...ownedPlanets, ...exploredPlanets];
  const planetsById = new Map(allPlanets.map((p) => [p.id, p]));
  const designIds = new Map(shipDesigns.map((d) => [d.id, d]));
  return ownShips
    .filter((s) => {
      if (!(s.location_type === 'star' || s.location_type === 'planet')) return false;
      const shipStarId =
        s.location_type === 'planet'
          ? (s.star_id ?? planetsById.get(s.location_id)?.star_id)
          : s.location_id;
      if (shipStarId !== selectedStar) return false;
      const design = s.design ?? designIds.get(s.design_id);
      return !!design && designHasTroopPods(design);
    })
    .sort((a, b) => {
      const aDesign = a.design ?? designIds.get(a.design_id);
      const bDesign = b.design ?? designIds.get(b.design_id);
      return (
        (aDesign && designHasFTL(aDesign) ? 1 : 0) - (bDesign && designHasFTL(bDesign) ? 1 : 0)
      );
    });
}

/** Compute set of planet IDs whose star systems contain enemy combat ships. */
export function computeEnemyCombatPlanetIds(
  ownedPlanets: PlanetWithStats[],
  exploredPlanets: PlanetWithStats[],
  detectedShips: Ship[],
  shipComponents: ShipComponent[]
): Set<number> {
  const allPlanets = [...ownedPlanets, ...exploredPlanets];
  const result = new Set<number>();
  for (const s of detectedShips) {
    if (s.location_type === 'transit' || !s.design) continue;
    if (computeShipAttack(s.design.components, shipComponents) <= 0) continue;
    if (s.location_type === 'planet') {
      result.add(s.location_id);
    } else if (s.location_type === 'star') {
      for (const p of allPlanets) {
        if (p.star_id === s.location_id) result.add(p.id);
      }
    }
  }
  return result;
}
