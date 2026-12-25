import type { Star } from '@mooo/shared';
import type { AiGameState } from './types.js';
import { DEFAULT_AI_CONFIG, type AiConfig } from './config.js';
import { getReachableStarIds, scoreColonizePlanet } from './scoring.js';
import { getExploredStarIds, isScoutDesign } from './helpers.js';

export interface ColonizeTarget {
  planetId: number;
  starId: number;
  score: number;
}

/** True when the AI has the configured minimum range/propulsion technology. */
export function hasRequiredRangeTech(
  state: AiGameState,
  config: AiConfig = DEFAULT_AI_CONFIG
): boolean {
  const requiredLevel = config.expansion.requiredRangeTechLevel;
  const propulsionLevel = state.research.maxLevels.propulsion ?? 0;
  if (propulsionLevel >= requiredLevel) return true;
  return requiredLevel <= 4 && state.research.researchedTechNames.includes('Quantum Fuel Cells');
}

/** Unowned, colonizable explored planets with an attractive score at reachable stars. */
export function getReachableAttractiveColonyTargets(
  state: AiGameState,
  config: AiConfig = DEFAULT_AI_CONFIG
): ColonizeTarget[] {
  const reachableStarIds = getReachableStarIds(state);
  const targets: ColonizeTarget[] = [];

  const seenPlanetIds = new Set<number>();
  const addPlanet = (planet: (typeof state.exploredPlanets)[string]) => {
    if (seenPlanetIds.has(planet.id)) return;
    seenPlanetIds.add(planet.id);
    if (planet.owner_id !== null) return;
    if (!reachableStarIds.has(planet.star_id)) return;
    const score = scoreColonizePlanet(planet, state.player, config);
    if (score >= config.expansion.attractiveColonizeScore) {
      targets.push({ planetId: planet.id, starId: planet.star_id, score });
    }
  };

  for (const planet of Object.values(state.exploredPlanets)) addPlanet(planet);
  for (const planet of Object.values(state.planets)) addPlanet(planet);

  targets.sort((a, b) => b.score - a.score);
  return targets;
}

export function hasReachableAttractiveColony(
  state: AiGameState,
  config: AiConfig = DEFAULT_AI_CONFIG
): boolean {
  return getReachableAttractiveColonyTargets(state, config).length > 0;
}

/** Reachable star systems not yet marked as explored by the server. */
export function getReachableUnexploredStars(state: AiGameState): Star[] {
  const reachableStarIds = getReachableStarIds(state);
  const exploredStarIds = getExploredStarIds(state);
  return state.stars.filter(
    (star) => reachableStarIds.has(star.id) && !exploredStarIds.has(star.id)
  );
}

/** True when the AI owns a scout design or can create one from available components. */
export function hasScoutCapability(state: AiGameState): boolean {
  if (state.shipDesigns.some((d) => d.owner_id === state.player.id && isScoutDesign(d))) {
    return true;
  }
  const ftl = state.shipComponents.find((c) => c.name === 'ftl_drive');
  if (!ftl) return false;
  if (ftl.tech_name && !state.research.researchedTechNames.includes(ftl.tech_name)) {
    return false;
  }
  return true;
}

/**
 * Initial expansion completes when the required range tech is researched,
 * no reachable attractive unowned colony remains, and no reachable star is
 * unexplored (unless scouting is impossible).
 */
export function isInitialExpansionComplete(
  state: AiGameState,
  config: AiConfig = DEFAULT_AI_CONFIG
): boolean {
  if (!hasRequiredRangeTech(state, config)) return false;
  if (hasReachableAttractiveColony(state, config)) return false;
  if (getReachableUnexploredStars(state).length > 0 && hasScoutCapability(state)) {
    return false;
  }
  return true;
}
