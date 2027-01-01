import type { Ship, ShipComponent } from '@mooo/shared';
import { computeFleetStrength } from '@mooo/shared';
import type { AiGameState } from './types.js';
import { DEFAULT_AI_CONFIG, type AiConfig } from './config.js';
import {
  getOwnedStarIds,
  isAiStateView,
  isArmedDesign,
  isArmedShip,
  resolveStateView,
  type AiStateView,
} from './stateView.js';

type MilitaryInput = AiGameState | AiStateView;

function stateOf(input: MilitaryInput): AiGameState {
  return isAiStateView(input) ? input.state : input;
}

function viewOf(input: MilitaryInput): AiStateView {
  return resolveStateView(input);
}

/** Count armed ships using shared capability detection (config-aware when available). */
export function countArmedShips(
  ships: Ship[],
  componentConfigs?: readonly ShipComponent[]
): number {
  if (componentConfigs && componentConfigs.length > 0) {
    return computeFleetStrength(ships, [...componentConfigs]).armedCount;
  }
  return ships.filter((ship) => isArmedShip(ship, componentConfigs)).length;
}

/** Returns true when any detected enemy ship carries troop pods. */
export function hasDetectedTroopShips(
  input: MilitaryInput,
  blockedOpponentIds?: Set<number>
): boolean {
  const state = stateOf(input);
  for (const ship of state.detectedEnemyShips) {
    if (blockedOpponentIds?.has(ship.owner_id)) continue;
    if (ship.troops != null && ship.troops <= 0) continue;
    const design = ship.design as { components: string[] } | undefined;
    if (design?.components.includes('troop_pod')) return true;
  }
  // Spotted ships only expose hull size and name, not components — can't determine.
  return false;
}

/** Estimate the AI's own offensive fleet power (owned armed ships, including transit). */
export function estimateOwnOffensiveFleetPower(input: MilitaryInput): number {
  const state = stateOf(input);
  const ownShips = state.ships.filter((ship) => ship.owner_id === state.player.id);
  if (state.shipComponents.length > 0) {
    return computeFleetStrength(ownShips, state.shipComponents).armedCount;
  }
  return ownShips.filter((ship) => isArmedShip(ship, state.shipComponents)).length;
}

/** Estimate visible enemy offensive fleet power per opponent (no static defenses). */
export function estimateVisibleOffensiveFleetByOpponent(input: MilitaryInput): Map<number, number> {
  const state = stateOf(input);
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
export function getStrongestVisibleOpponentOffensivePower(input: MilitaryInput): number {
  const state = stateOf(input);
  const byOpponent = estimateVisibleOffensiveFleetByOpponent(input);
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
export function countQueuedWarships(input: MilitaryInput): number {
  const state = stateOf(input);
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
  input: MilitaryInput,
  config: AiConfig = DEFAULT_AI_CONFIG
): number {
  const state = stateOf(input);
  const strongest = getStrongestVisibleOpponentOffensivePower(input);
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

/** Estimate the AI's own military strength (armed ships + orbital defense). */
export function estimateOwnMilitaryStrength(input: MilitaryInput): number {
  const state = stateOf(input);
  let strength = estimateOwnOffensiveFleetPower(input);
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
export function estimateVisibleEnemyMilitaryByOpponent(input: MilitaryInput): Map<number, number> {
  const state = stateOf(input);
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

/** Estimate total visible enemy military strength from fog-of-war information. */
export function estimateVisibleEnemyMilitary(input: MilitaryInput): number {
  let strength = 0;
  for (const value of estimateVisibleEnemyMilitaryByOpponent(input).values()) {
    strength += value;
  }
  return strength;
}

/** Get opponent IDs the AI has seen (via ships or explored enemy planets). */
export function getKnownOpponentIds(input: MilitaryInput): Set<number> {
  const state = stateOf(input);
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
  input: MilitaryInput,
  opponentId: number,
  ratio = 1
): boolean {
  const enemyStrength = estimateVisibleEnemyMilitaryByOpponent(input).get(opponentId) ?? 0;
  if (enemyStrength <= 0) return true;
  const ownStrength = estimateOwnMilitaryStrength(input);
  return ownStrength > enemyStrength * Math.max(0, ratio);
}

/** Opponent IDs the AI currently has a visible military advantage over. */
export function getWeakerOpponentIds(input: MilitaryInput, ratio = 1): Set<number> {
  const result = new Set<number>();
  for (const opponentId of getKnownOpponentIds(input)) {
    if (hasMilitaryAdvantageOver(input, opponentId, ratio)) result.add(opponentId);
  }
  return result;
}

/** Get enemy armed ships at a given star system. */
export function getEnemyArmedShipsAtStar(input: MilitaryInput, starId: number): Ship[] {
  const state = stateOf(input);
  const view = viewOf(input);
  const result: Ship[] = [];
  for (const ship of state.detectedEnemyShips) {
    if (!isArmedShip(ship, state.shipComponents)) continue;
    if (ship.location_type === 'star' && ship.location_id === starId) {
      result.push(ship);
    } else if (ship.location_type === 'planet') {
      const planet = view.planetsById.get(ship.location_id);
      if (planet?.star_id === starId) result.push(ship);
    }
  }
  return result;
}

/** Get the star IDs where enemy armed ships are detected. */
export function getEnemyArmedStarIds(input: MilitaryInput): Set<number> {
  const state = stateOf(input);
  const view = viewOf(input);
  const ids = new Set<number>();
  const { player } = state;

  for (const ship of state.detectedEnemyShips) {
    if (!isArmedShip(ship, state.shipComponents)) continue;
    if (ship.location_type === 'star') {
      ids.add(ship.location_id);
    } else if (ship.location_type === 'planet') {
      const planet = view.planetsById.get(ship.location_id);
      if (planet) ids.add(planet.star_id);
    } else if (ship.location_type === 'transit' && ship.dest_star_id != null) {
      ids.add(ship.dest_star_id);
    }
  }

  // Also mark stars with enemy planets that have planetary defense
  for (const planet of Object.values(state.exploredPlanets)) {
    if (planet.owner_id === null || planet.owner_id === player.id) continue;
    if ((planet.defense ?? 0) > 0) ids.add(planet.star_id);
  }

  return ids;
}

export { getOwnedStarIds };
