import type { PlanetWithStats, ShipComponent, ShipDesign, Star, Ship } from '@mooo/shared';
import {
  computeReachableStars,
  designIsArmed,
  getBlockadingPlayerIds,
  shipIsArmed,
  starDistance,
  computeThreatLevel as computeSharedThreatLevel,
} from '@mooo/shared';
import type { AiGameState } from './types.js';
import { DEFAULT_AI_CONFIG, type AiConfig } from './config.js';

/** Cached indexes and derived data for one AI game state snapshot. */
export interface AiStateView {
  state: AiGameState;
  config: AiConfig;
  planetsById: ReadonlyMap<number, PlanetWithStats>;
  knownPlanets: PlanetWithStats[];
  starsById: Map<number, Star>;
  ownedStarIds: Set<number>;
  exploredStarIds: Set<number>;
  reachableStarIds: Set<number>;
}

export function isAiStateView(input: AiGameState | AiStateView): input is AiStateView {
  return 'planetsById' in input;
}

/** Build the shared lookup indexes used by all AI strategies. */
export function createStateView(
  state: AiGameState,
  config: AiConfig = DEFAULT_AI_CONFIG
): AiStateView {
  const planetsById = new Map<number, PlanetWithStats>();
  for (const planet of Object.values(state.exploredPlanets)) planetsById.set(planet.id, planet);
  for (const planet of Object.values(state.planets)) planetsById.set(planet.id, planet);
  const knownPlanets = [...planetsById.values()];
  const starsById = new Map(state.stars.map((star) => [star.id, star]));
  const ownedStarIds = new Set<number>();
  for (const planet of Object.values(state.planets)) ownedStarIds.add(planet.star_id);
  const exploredStarIds = new Set(state.exploredStarIds);

  const excludedStarIds = new Set<number>();
  for (const starId of ownedStarIds) {
    const blockaderIds = getBlockadingPlayerIds(state.ships, starId, state.shipComponents);
    blockaderIds.delete(state.player.id);
    if (blockaderIds.size > 0) excludedStarIds.add(starId);
  }
  const reachableStarIds = computeReachableStars(
    state.stars,
    [...ownedStarIds],
    state.player.max_ship_range,
    excludedStarIds
  );

  return {
    state,
    config,
    planetsById,
    knownPlanets,
    starsById,
    ownedStarIds,
    exploredStarIds,
    reachableStarIds,
  };
}

export function resolveStateView(
  input: AiGameState | AiStateView,
  config: AiConfig = DEFAULT_AI_CONFIG
): AiStateView {
  return isAiStateView(input) ? input : createStateView(input, config);
}

export function findPlanetById(
  input: AiGameState | AiStateView,
  planetId: number
): PlanetWithStats | undefined {
  return resolveStateView(input).planetsById.get(planetId);
}

export function getStarsById(input: AiGameState | AiStateView): Map<number, Star> {
  return resolveStateView(input).starsById;
}

export function getOwnedStarIds(input: AiGameState | AiStateView): Set<number> {
  return resolveStateView(input).ownedStarIds;
}

export function getExploredStarIds(input: AiGameState | AiStateView): Set<number> {
  return resolveStateView(input).exploredStarIds;
}

export function getBuildQueueForStar(state: AiGameState, starId: number) {
  return state.shipBuildQueues[String(starId)] ?? [];
}

export function getHomeworld(state: AiGameState): PlanetWithStats | null {
  for (const planet of Object.values(state.planets)) {
    if (planet.owner_id === state.player.id && planet.name === state.player.homeworld_name) {
      return planet;
    }
  }
  return null;
}

export function getHomeworldStarId(state: AiGameState): number | null {
  return getHomeworld(state)?.star_id ?? null;
}

export function getReachableStarIds(input: AiGameState | AiStateView): Set<number> {
  return resolveStateView(input).reachableStarIds;
}

export function isExpansionPhase(state: AiGameState): boolean {
  return state.detectedEnemyShips.length === 0 && state.spottedEnemyShips.length === 0;
}

/** Get the star ID a ship is currently at. Returns null for ships in transit. */
export function getShipStarId(input: AiGameState | AiStateView, ship: Ship): number | null {
  if (ship.location_type === 'star') return ship.location_id;
  if (ship.location_type === 'planet') {
    return resolveStateView(input).planetsById.get(ship.location_id)?.star_id ?? null;
  }
  return null;
}

export function isArmedDesign(
  design: ShipDesign | { components: readonly string[] } | null | undefined,
  componentConfigs?: readonly ShipComponent[]
): boolean {
  return designIsArmed(design, componentConfigs);
}

export function isArmedShip(ship: Ship, componentConfigs?: readonly ShipComponent[]): boolean {
  return shipIsArmed(ship, componentConfigs);
}

export { designIsArmed, shipIsArmed };

export function computeThreatLevel(input: AiGameState | AiStateView): number {
  const view = resolveStateView(input);
  const state = view.state;
  return computeSharedThreatLevel({
    warState: state.warState,
    detectedEnemyShips: state.detectedEnemyShips,
    spottedEnemyShips: state.spottedEnemyShips,
    ownedStarIds: view.ownedStarIds,
    starsById: view.starsById,
    ownShipCount: state.ships.length,
    componentConfigs: state.shipComponents,
  });
}

export { starDistance };
