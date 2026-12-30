import type {
  Ship,
  PlanetWithStats,
  ShipDesign,
  Player,
  PlayerPublic,
  ShipComponent,
  DiplomaticState,
} from '@mooo/shared';
import {
  designHasColonyBase,
  designColonyPodPop,
  designHasTroopPods,
  designHasFTL,
  designIsInterstellarTroopShip,
  designIsRegularTroopTransport,
  shipLoadedTroops,
  shipTroopCapacity,
  computeShipAttack,
  parseAttackTargets,
  treatyAllowsCombat,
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

/** True when a troop ship has no troops loaded (0 = empty; null/undefined = full). */
export function isShipEmpty(ship: Ship): boolean {
  return ship.troops != null && ship.troops <= 0;
}

/**
 * IDs of loaded regular in-system troop transports at the same star that can
 * load troops onto the target interstellar troop ship. Returns [] if target
 * cannot load troops (not an interstellar troop ship, or already full).
 */
export function computeLoadTroopsDonorIds(
  targetShip: Ship,
  shipsAtStar: Ship[],
  designsById: Map<number, ShipDesign>,
  shipComponents: ShipComponent[]
): number[] {
  const targetDesign = designsById.get(targetShip.design_id);
  if (!targetDesign || !designIsInterstellarTroopShip(targetDesign)) return [];
  const targetWithDesign = { ...targetShip, design: targetDesign };
  if (
    shipLoadedTroops(targetWithDesign, shipComponents) >=
    shipTroopCapacity(targetWithDesign, shipComponents)
  ) {
    return [];
  }
  return shipsAtStar
    .filter((s) => {
      if (s.id === targetShip.id || s.owner_id !== targetShip.owner_id) return false;
      const design = designsById.get(s.design_id);
      if (!design || !designIsRegularTroopTransport(design)) return false;
      return shipLoadedTroops({ ...s, design }, shipComponents) > 0;
    })
    .map((s) => s.id);
}

/**
 * Compute set of planet IDs whose star systems contain opponent combat ships
 * that block invasion. Ships owned by the current player or by treaty partners
 * that suppress combat (allies, NAP+, peace, ceasefire) never block. Ships
 * whose owner is explicitly targeted by the current player's attack order in
 * that star system are excluded, since space combat will resolve before ground
 * combat next turn.
 */
export function computeEnemyCombatPlanetIds(
  ownedPlanets: PlanetWithStats[],
  exploredPlanets: PlanetWithStats[],
  detectedShips: Ship[],
  shipComponents: ShipComponent[],
  ownShips: readonly Ship[] = [],
  currentPlayerId?: number,
  diplomaticStates: readonly DiplomaticState[] = []
): Set<number> {
  const allPlanets = [...ownedPlanets, ...exploredPlanets];
  const planetsById = new Map(allPlanets.map((p) => [p.id, p]));
  const result = new Set<number>();
  for (const s of detectedShips) {
    if (currentPlayerId != null && s.owner_id === currentPlayerId) continue;
    const diplomaticState = diplomaticStates.find((d) => d.opponentId === s.owner_id);
    if (diplomaticState?.treaty && !treatyAllowsCombat(diplomaticState.treaty)) continue;
    if (s.location_type === 'transit' || !s.design) continue;
    if (computeShipAttack(s.design.components, shipComponents) <= 0) continue;

    let starId: number | null = null;
    const affectedPlanetIds: number[] = [];
    if (s.location_type === 'planet') {
      const planet = planetsById.get(s.location_id);
      if (!planet) continue;
      starId = planet.star_id;
      affectedPlanetIds.push(planet.id);
    } else if (s.location_type === 'star') {
      starId = s.location_id;
      for (const p of allPlanets) {
        if (p.star_id === s.location_id) affectedPlanetIds.push(p.id);
      }
    }
    if (starId === null || affectedPlanetIds.length === 0) continue;

    const targetedByOwnShips = ownShips.some((own) => {
      if (currentPlayerId != null && own.owner_id !== currentPlayerId) return false;
      let ownStarId: number | null = null;
      if (own.location_type === 'star') ownStarId = own.location_id;
      else if (own.location_type === 'planet') {
        ownStarId = planetsById.get(own.location_id)?.star_id ?? null;
      }
      if (ownStarId !== starId) return false;
      const parsed = parseAttackTargets(own.attack_targets);
      return parsed !== null && parsed.includes(s.owner_id);
    });
    if (targetedByOwnShips) continue;

    for (const planetId of affectedPlanetIds) result.add(planetId);
  }
  return result;
}
