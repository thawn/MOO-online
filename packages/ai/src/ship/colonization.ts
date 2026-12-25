import { effectiveMaxPop } from '@mooo/shared';
import type { AiGameState, ColonizeAction, LandColonistsAction } from '../types.js';
import { getShipStarId, sortNonFtlFirst } from '../helpers.js';
import { scoreColonizePlanet } from './targets.js';
import { DEFAULT_AI_CONFIG, type AiConfig } from '../config.js';

/**
 * Determine colonization actions.
 */
export function getColonizeActions(
  state: AiGameState,
  config: AiConfig = DEFAULT_AI_CONFIG
): ColonizeAction[] {
  const actions: ColonizeAction[] = [];
  const assignedPlanetIds = new Set<number>();

  // Find colony ships at stars or planets — prefer non-FTL colony bases first
  const colonyShips = state.ships
    .filter((s) => {
      const design = s.design as { components: string[] } | undefined;
      return (
        design?.components.includes('colony_base') &&
        (s.location_type === 'star' || s.location_type === 'planet')
      );
    })
    .sort((a, b) => sortNonFtlFirst(a, b));

  for (const ship of colonyShips) {
    const shipStarId = getShipStarId(state, ship);
    if (!shipStarId) continue;

    // Find best colonizable planet at this star
    let bestPlanetId: number | null = null;
    let bestScore = -Infinity;

    for (const [, planet] of Object.entries(state.exploredPlanets)) {
      if (
        planet.star_id === shipStarId &&
        planet.owner_id === null &&
        !assignedPlanetIds.has(planet.id)
      ) {
        const score = scoreColonizePlanet(planet, state.player, config);
        if (score > bestScore) {
          bestScore = score;
          bestPlanetId = planet.id;
        }
      }
    }

    if (bestPlanetId !== null) {
      actions.push({
        type: 'colonize',
        shipId: ship.id,
        planetId: bestPlanetId,
      });
      assignedPlanetIds.add(bestPlanetId);
    }
  }

  return actions;
}

/**
 * Determine land colonists actions.
 */
export function getLandColonistsActions(state: AiGameState): LandColonistsAction[] {
  const actions: LandColonistsAction[] = [];

  //  Find colony pod ships that could unload — prefer non-FTL transports first
  const podShips = state.ships
    .filter((s) => {
      const design = s.design as { components: string[] } | undefined;
      return (
        design?.components.includes('colony_pod') &&
        (s.location_type === 'star' || s.location_type === 'planet')
      );
    })
    .sort((a, b) => sortNonFtlFirst(a, b));

  for (const podShip of podShips) {
    const shipStarId = getShipStarId(state, podShip);
    if (!shipStarId) continue;

    // Find owned planet at this star with room for pop
    let targetPlanet: {
      id: number;
      population: number;
      max_pop: number;
      pollution: number;
    } | null = null;
    let bestRoom = -Infinity;

    for (const [, planet] of Object.entries(state.planets)) {
      if (planet.star_id === shipStarId && planet.owner_id === state.player.id) {
        const room = effectiveMaxPop(planet) - planet.population;
        if (room > bestRoom) {
          bestRoom = room;
          targetPlanet = {
            id: planet.id,
            population: planet.population,
            max_pop: planet.max_pop,
            pollution: planet.pollution,
          };
        }
      }
    }

    if (targetPlanet && bestRoom > 0.05) {
      actions.push({
        type: 'landColonists',
        planetId: targetPlanet.id,
        shipIds: [podShip.id],
      });
    }
  }

  return actions;
}
