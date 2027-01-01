import type { Star, Ship, PlanetWithStats, ShipComponent } from '@mooo/shared';
import {
  starDistance as sharedStarDistance,
  computeReachableStars,
  computeThreatLevel as computeSharedThreatLevel,
  designIsArmed,
  getBlockadingPlayerIds,
  isEnvironmentColonizable,
  shipIsArmed,
} from '@mooo/shared';
import type { AiGameState } from './types.js';
import { DEFAULT_AI_CONFIG, type AiConfig } from './config.js';

/** Euclidean distance between two stars — re-exported from shared */
export { sharedStarDistance as starDistance };

/** Find a planet by ID in owned then explored planets */
export function findPlanetById(state: AiGameState, planetId: number): PlanetWithStats | undefined {
  return (
    state.planets[String(planetId)] ||
    Object.values(state.exploredPlanets).find((p) => p.id === planetId)
  );
}

/** Get all stars, keyed by id */
export function getStarsById(state: AiGameState): Map<number, Star> {
  return new Map(state.stars.map((s) => [s.id, s]));
}

/** Get the player's owned star IDs */
export function getOwnedStarIds(state: AiGameState): Set<number> {
  const ids = new Set<number>();
  for (const p of Object.values(state.planets)) {
    ids.add(p.star_id);
  }
  return ids;
}

/** Get build queue for a star */
export function getBuildQueueForStar(state: AiGameState, starId: number) {
  return state.shipBuildQueues[String(starId)] ?? [];
}

/** Score a planet for colonization. Higher = more desirable. */
export function scoreColonizePlanet(
  planet: {
    id: number;
    star_id: number;
    max_pop: number;
    environment: string;
    special: string;
    owner_id: number | null;
  },
  player: AiGameState['player'],
  config: AiConfig = DEFAULT_AI_CONFIG
): number {
  if (planet.owner_id !== null) return -Infinity;
  if (!isEnvironmentColonizable(planet.environment, player)) return -Infinity;

  let score = 0;
  score += planet.max_pop * config.expansion.colonizePopWeight;

  if (planet.environment === player.optimal_env) {
    score += config.expansion.optimalEnvBonus;
  }

  const specials = planet.special
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (specials.length > 1) {
    score += specials.length * config.expansion.specialBonus;
  }

  return score;
}

/** Check if a design already exists by name */
export function designExists(state: AiGameState, name: string): boolean {
  return state.shipDesigns.some((d) => d.name === name);
}

/** Get the player's homeworld by matching homeworld_name */
export function getHomeworld(state: AiGameState): PlanetWithStats | null {
  for (const p of Object.values(state.planets)) {
    if (p.owner_id === state.player.id && p.name === state.player.homeworld_name) {
      return p;
    }
  }
  return null;
}

/** Get the star ID of the player's homeworld */
export function getHomeworldStarId(state: AiGameState): number | null {
  const hw = getHomeworld(state);
  return hw?.star_id ?? null;
}

/** Get all star IDs reachable from owned territory (within max_ship_range of any owned star) */
export function getReachableStarIds(state: AiGameState): Set<number> {
  const ownedStarIds = getOwnedStarIds(state);

  // Exclude enemy-blockaded owned stars from range base set
  const excludedStarIds = new Set<number>();
  for (const starId of ownedStarIds) {
    const blockaderIds = getBlockadingPlayerIds(state.ships, starId, state.shipComponents);
    blockaderIds.delete(state.player.id);
    if (blockaderIds.size > 0) {
      excludedStarIds.add(starId);
    }
  }
  return computeReachableStars(
    state.stars,
    [...ownedStarIds],
    state.player.max_ship_range,
    excludedStarIds
  );
}

/**
 * Returns true when the AI is in expansion phase:
 * opponents have not yet been detected.
 */
export function isExpansionPhase(state: AiGameState): boolean {
  return state.detectedEnemyShips.length === 0 && state.spottedEnemyShips.length === 0;
}

/**
 * Returns true when any detected enemy ship carries troop pods.
 */
export function hasDetectedTroopShips(
  state: AiGameState,
  blockedOpponentIds?: Set<number>
): boolean {
  for (const ship of state.detectedEnemyShips) {
    if (blockedOpponentIds?.has(ship.owner_id)) continue;
    if (ship.troops != null && ship.troops <= 0) continue;
    const design = ship.design as { components: string[] } | undefined;
    if (design?.components.includes('troop_pod')) return true;
  }
  // Spotted ships only expose hull size and name, not components — can't determine.
  return false;
}

/** Check if a design contains any weapon component. */
export function isArmedDesign(
  design: { components: Array<string> } | undefined,
  componentConfigs?: readonly ShipComponent[]
): boolean {
  return designIsArmed(design, componentConfigs);
}

/**
 * Check if a ship is armed (has any weapon component).
 */
export function isArmedShip(ship: Ship, componentConfigs?: readonly ShipComponent[]): boolean {
  return shipIsArmed(ship, componentConfigs);
}

/** Compute threat level with full AI state context, including proximity and capabilities. */
export function computeThreatLevel(state: AiGameState): number {
  return computeSharedThreatLevel({
    warState: state.warState,
    detectedEnemyShips: state.detectedEnemyShips,
    spottedEnemyShips: state.spottedEnemyShips,
    ownedStarIds: getOwnedStarIds(state),
    starsById: getStarsById(state),
    ownShipCount: state.ships.length,
    componentConfigs: state.shipComponents,
  });
}

/** Estimate the AI's own offensive fleet power (owned armed ships, including transit). */
export function estimateOwnOffensiveFleetPower(state: AiGameState): number {
  let strength = 0;
  for (const ship of state.ships) {
    if (ship.owner_id === state.player.id && isArmedShip(ship, state.shipComponents)) strength += 1;
  }
  return strength;
}

/** Estimate visible enemy offensive fleet power per opponent (no static defenses). */
export function estimateVisibleOffensiveFleetByOpponent(state: AiGameState): Map<number, number> {
  const byOpponent = new Map<number, number>();
  const add = (opponentId: number, amount: number) => {
    if (opponentId === state.player.id) return;
    byOpponent.set(opponentId, (byOpponent.get(opponentId) ?? 0) + amount);
  };

  for (const ship of state.detectedEnemyShips) {
    if (isArmedShip(ship, state.shipComponents)) add(ship.owner_id, 1);
  }
  for (const ship of state.spottedEnemyShips) {
    add(ship.owner_id, 0.5);
  }
  return byOpponent;
}

/** Strongest visible opponent offensive fleet power (player + AIs). */
export function getStrongestVisibleOpponentOffensivePower(state: AiGameState): number {
  const byOpponent = estimateVisibleOffensiveFleetByOpponent(state);
  let strongest = 0;
  for (const opponent of Object.values(state.opponents)) {
    strongest = Math.max(strongest, byOpponent.get(opponent.id) ?? 0);
  }
  for (const value of byOpponent.values()) {
    strongest = Math.max(strongest, value);
  }
  return strongest;
}

/** Count queued items whose design carries a weapon component. */
export function countQueuedWarships(state: AiGameState): number {
  const warDesignIds = new Set(
    state.shipDesigns
      .filter((d) => d.owner_id === state.player.id && isArmedDesign(d, state.shipComponents))
      .map((d) => d.id)
  );
  let count = 0;
  for (const queue of Object.values(state.shipBuildQueues)) {
    for (const item of queue) {
      if (warDesignIds.has(item.design_id)) count++;
    }
  }
  return count;
}

/** Desired warship count based on strongest visible opponent and config. */
export function getDesiredWarshipCount(
  state: AiGameState,
  config: AiConfig = DEFAULT_AI_CONFIG
): number {
  const strongest = getStrongestVisibleOpponentOffensivePower(state);
  const ratio = config.military.militaryRatioToOpponent;
  const enemyTarget =
    ratio > 0
      ? Math.ceil(strongest * ratio)
      : Math.max(2, state.detectedEnemyShips.length + state.spottedEnemyShips.length);
  const warMultiplier = state.warState === 'war' ? config.military.warWarshipMultiplier : 1;
  return Math.max(
    config.military.minWarships,
    Math.ceil((enemyTarget + config.military.warshipBuffer) * warMultiplier)
  );
}

/**
 * Estimate the AI's own military strength (armed ships + orbital defense).
 */
export function estimateOwnMilitaryStrength(state: AiGameState): number {
  let strength = estimateOwnOffensiveFleetPower(state);
  for (const planet of Object.values(state.planets)) {
    if (
      planet.owner_id === state.player.id &&
      planet.owner_id !== null &&
      (planet.defense ?? 0) > 0
    ) {
      strength += 0.5;
    }
  }
  return strength;
}

/**
 * Estimate visible enemy military strength per opponent from fog-of-war
 * information. Armed detected ships count 1 each, spotted ships count 0.5
 * (loadout unknown), and known enemy planets with planetary defense count 0.5.
 */
export function estimateVisibleEnemyMilitaryByOpponent(state: AiGameState): Map<number, number> {
  const byOpponent = new Map<number, number>();
  const add = (opponentId: number, amount: number) => {
    if (opponentId === state.player.id) return;
    byOpponent.set(opponentId, (byOpponent.get(opponentId) ?? 0) + amount);
  };

  for (const ship of state.detectedEnemyShips) {
    if (isArmedShip(ship, state.shipComponents)) add(ship.owner_id, 1);
  }
  for (const ship of state.spottedEnemyShips) {
    add(ship.owner_id, 0.5);
  }
  for (const planet of Object.values(state.exploredPlanets)) {
    if (planet.owner_id !== null && (planet.defense ?? 0) > 0) {
      add(planet.owner_id, 0.5);
    }
  }
  return byOpponent;
}

/**
 * Estimate total visible enemy military strength from fog-of-war information.
 */
export function estimateVisibleEnemyMilitary(state: AiGameState): number {
  let strength = 0;
  for (const value of estimateVisibleEnemyMilitaryByOpponent(state).values()) {
    strength += value;
  }
  return strength;
}

/** Get opponent IDs the AI has seen (via ships or explored enemy planets). */
export function getKnownOpponentIds(state: AiGameState): Set<number> {
  const ids = new Set<number>();
  for (const planet of Object.values(state.exploredPlanets)) {
    if (planet.owner_id !== null && planet.owner_id !== state.player.id) {
      ids.add(planet.owner_id);
    }
  }
  for (const planet of Object.values(state.planets)) {
    if (planet.owner_id !== null && planet.owner_id !== state.player.id) {
      ids.add(planet.owner_id);
    }
  }
  for (const ship of state.detectedEnemyShips) {
    if (ship.owner_id !== state.player.id) ids.add(ship.owner_id);
  }
  for (const ship of state.spottedEnemyShips) {
    if (ship.owner_id !== state.player.id) ids.add(ship.owner_id);
  }
  for (const dip of state.diplomaticStates ?? []) {
    ids.add(dip.opponentId);
  }
  return ids;
}

/**
 * True when the AI's visible military is stronger than the opponent's visible
 * military. An opponent with no visible military is always considered weaker.
 */
export function hasMilitaryAdvantageOver(
  state: AiGameState,
  opponentId: number,
  ratio = 1
): boolean {
  const enemyStrength = estimateVisibleEnemyMilitaryByOpponent(state).get(opponentId) ?? 0;
  if (enemyStrength <= 0) return true;
  const ownStrength = estimateOwnMilitaryStrength(state);
  return ownStrength > enemyStrength * Math.max(0, ratio);
}

/** Opponent IDs the AI currently has a visible military advantage over. */
export function getWeakerOpponentIds(state: AiGameState, ratio = 1): Set<number> {
  const result = new Set<number>();
  for (const opponentId of getKnownOpponentIds(state)) {
    if (hasMilitaryAdvantageOver(state, opponentId, ratio)) {
      result.add(opponentId);
    }
  }
  return result;
}

/**
 * Get enemy armed ships at a given star system.
 */
export function getEnemyArmedShipsAtStar(state: AiGameState, starId: number): Ship[] {
  const result: Ship[] = [];
  for (const ship of state.detectedEnemyShips) {
    if (!isArmedShip(ship, state.shipComponents)) continue;
    if (ship.location_type === 'star' && ship.location_id === starId) {
      result.push(ship);
    } else if (ship.location_type === 'planet') {
      const planet = findPlanetById(state, ship.location_id);
      if (planet?.star_id === starId) {
        result.push(ship);
      }
    }
  }
  return result;
}

/**
 * Get the star IDs where enemy armed ships are detected.
 */
export function getEnemyArmedStarIds(state: AiGameState): Set<number> {
  const ids = new Set<number>();
  const { player } = state;

  for (const ship of state.detectedEnemyShips) {
    if (!isArmedShip(ship, state.shipComponents)) continue;
    if (ship.location_type === 'star') {
      ids.add(ship.location_id);
    } else if (ship.location_type === 'planet') {
      const planet = findPlanetById(state, ship.location_id);
      if (planet) ids.add(planet.star_id);
    } else if (ship.location_type === 'transit' && ship.dest_star_id != null) {
      ids.add(ship.dest_star_id);
    }
  }

  // Also mark stars with enemy planets that have planetary defense
  for (const planet of Object.values(state.exploredPlanets)) {
    if (planet.owner_id === null || planet.owner_id === player.id) continue;
    if ((planet.defense ?? 0) > 0) {
      ids.add(planet.star_id);
    }
  }

  return ids;
}
