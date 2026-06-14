import type { SliderKey } from '@mooo/shared';
import type { PlanetWithStats, Player, PlanetSpecialBonus } from '@mooo/shared';
import type { Ship, ShipComponent } from '@mooo/shared';
import { computeMinEcoPct, isEnvironmentColonizable } from '@mooo/shared';
import type { AiGameState, SetPlanetSlidersAction } from './types.js';
import {
  getOwnedStarIds,
  getStarsById,
  starDistance,
  getAdjacentStars,
  isExpansionPhase,
  getReachableStarIds,
  hasDetectedTroopShips,
} from './scoring.js';

/**
 * Check if there are colonizable planets at reachable stars that are not yet owned.
 */
function hasReachableColonizablePlanets(state: AiGameState): boolean {
  const reachableStarIds = getReachableStarIds(state);
  const ownedStarIds = getOwnedStarIds(state);
  for (const [, planet] of Object.entries(state.exploredPlanets)) {
    if (planet.owner_id === null &&
        reachableStarIds.has(planet.star_id) &&
        !ownedStarIds.has(planet.star_id)) {
      if (isEnvironmentColonizable(planet.environment, state.player)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Determine if there are threats detected near the player's territory.
 * Returns threat level 0-1 based on number and proximity of enemy ships.
 */
function computeThreatLevel(state: AiGameState): number {
  if (state.detectedEnemyShips.length === 0 && state.spottedEnemyShips.length === 0) {
    return 0;
  }
  const ownedStarIds = getOwnedStarIds(state);
  const starsById = getStarsById(state);
  let threatWeight = 0;

  for (const ship of state.detectedEnemyShips) {
    let closestDist = Infinity;
    for (const ownedId of ownedStarIds) {
      const ownedStar = starsById.get(ownedId);
      if (!ownedStar) continue;
      if (ship.location_type === 'star') {
        const shipStar = starsById.get(ship.location_id);
        if (shipStar) {
          closestDist = Math.min(closestDist, starDistance(ownedStar, shipStar));
        }
      }
    }
    if (closestDist < Infinity) {
      threatWeight += Math.max(0, 1 - closestDist / 20);
    }
  }

  return Math.min(1, threatWeight / Math.max(1, state.ships.length));
}

/**
 * Determine if there is a ground invasion threat — enemy troop ships detected.
 * Unlike space combat (handled by warships), planetary defense installations
 * are only needed when the opponent can actually land troops.
 */
function hasInvasionThreat(state: AiGameState): boolean {
  return hasDetectedTroopShips(state);
}

/**
 * Compute minimum eco percentage needed to avoid pollution accumulation.
 * Delegates to shared computeMinEcoPct.
 */
function computeMinEco(planet: PlanetWithStats): number {
  return computeMinEcoPct(planet.stats);
}

/**
 * Compute a scoring function for planet slider allocations.
 * Returns a score for a given allocation shape.
 */
function scoreAllocation(
  planet: PlanetWithStats,
  player: Player,
  shipPct: number,
  defensePct: number,
  industryPct: number,
  ecoPct: number,
  researchPct: number,
  turn: number,
  threatLevel: number,
  noDefense: boolean,
  invasionThreat: boolean,
  colonizeUrgent: boolean,
): number {
  let score = 0;

  const minEco = computeMinEco(planet);
  if (ecoPct < minEco) {
    score -= (minEco - ecoPct) * 50;
  } else {
    score += Math.min(ecoPct - minEco, 20) * 0.5;
  }

  // Industry building: high priority early game
  const industryRatio = planet.stats.max_industry > 0
    ? planet.industry / planet.stats.max_industry
    : 1;
  if (industryRatio < 0.5) {
    score += industryPct * 5 * (0.5 - industryRatio);
  } else if (industryRatio < 0.8) {
    score += industryPct * 2 * (0.8 - industryRatio);
  }

  // Defense: zero during expansion phase; only build when there's a ground
  // invasion threat (enemy troop ships detected). Space combat is handled
  // by warships, not planetary defense installations.
  if (noDefense) {
    score += defensePct * 0;
  } else if (invasionThreat) {
    // When troop ships are detected, always value defense significantly,
    // even if proximity-based threatLevel is low (enemy far away).
    const effectiveThreat = Math.max(threatLevel, 0.3);
    score += defensePct * effectiveThreat * 8;
  } else {
    score += defensePct * 0.5;
  }

  // Research: reduced but still active when colonize is urgent
  if (colonizeUrgent) {
    score += researchPct * 1.5;
  } else {
    score += researchPct * (0.5 + turn * 0.05);
  }

  // Ship production: high when colonize is urgent, but balanced with research
  if (colonizeUrgent) {
    score += shipPct * 4;
  } else if (turn < 15) {
    score += shipPct * 2;
  }

  // Bonus for large planets (more GDP to allocate)
  const gdpBonus = planet.stats.current_gdp / 100;
  score *= (1 + gdpBonus * 0.1);

  return score;
}

/**
 * Generate optimal slider allocation for a single planet.
 */
function optimizePlanetSliders(
  planet: PlanetWithStats,
  player: Player,
  state: AiGameState,
): Required<Pick<SetPlanetSlidersAction, 'shipResources' | 'defenseResources' | 'industryResources' | 'ecoResources' | 'researchResources'>> & { focus?: string } {
  const minEco = computeMinEco(planet);
  const threatLevel = computeThreatLevel(state);
  const invasionThreat = hasInvasionThreat(state);
  const turn = state.turn;
  const planetMinEco = Math.ceil(minEco);
  const noDefense = isExpansionPhase(state) || getOwnedStarIds(state).size < 3;
  const colonizeUrgent = hasReachableColonizablePlanets(state);

  // Early game priority order: industry > research > defense/ship
  // Mid game: research/ship depending on threats
  // Late game: defense heavy if threats
  const earlyGame = turn < 10;
  const midGame = turn >= 10 && turn < 25;
  const lateGame = turn >= 25;

  // Generate candidate allocations and score them
  let bestScore = -Infinity;
  let bestSliders = {
    shipResources: 5,
    defenseResources: 10,
    industryResources: 25,
    ecoResources: Math.max(planetMinEco, 20),
    researchResources: 40,
    focus: 'researchResources' as SliderKey,
  };

  // Step through a grid of allocations
  const ecoBase = Math.max(planetMinEco, 15);
  for (let eco = ecoBase; eco <= Math.min(ecoBase + 15, 40); eco += 5) {
    const remaining = 100 - eco;
    const steps = 10;
    for (let ind = 0; ind <= remaining; ind += Math.max(5, Math.floor(remaining / steps))) {
      const rem2 = remaining - ind;
      for (let def = 0; def <= rem2; def += Math.max(5, Math.floor(rem2 / steps))) {
        const rem3 = rem2 - def;
        for (let ship = 0; ship <= rem3; ship += Math.max(5, Math.floor(rem3 / steps))) {
          const research = rem3 - ship;
          if (research < 0 || ind < 0 || def < 0 || ship < 0 || eco < 0) continue;
          if (Math.abs(ind + def + ship + eco + research - 100) > 0.1) continue;

          const s = scoreAllocation(
            planet, player,
            ship, def, ind, eco, research,
            turn, threatLevel, noDefense, invasionThreat, colonizeUrgent,
          );
          if (s > bestScore) {
            bestScore = s;
            const focusChoice = eco === ecoBase
              ? (noDefense ? 'shipResources' as SliderKey : threatLevel > 0.3 ? 'defenseResources' as SliderKey : 'shipResources' as SliderKey)
              : 'ecoResources' as SliderKey;
            bestSliders = {
              shipResources: ship,
              defenseResources: def,
              industryResources: ind,
              ecoResources: eco,
              researchResources: research,
              focus: focusChoice,
            };
          }
        }
      }
    }
  }

  // Override: if early game and industry is low, push industry
  const industryRatio = planet.stats.max_industry > 0
    ? planet.industry / planet.stats.max_industry
    : 1;

  if (earlyGame && industryRatio < 0.3) {
    const boost = 20;
    bestSliders.industryResources = Math.min(bestSliders.industryResources + boost, 60);
    bestSliders.researchResources = Math.max(0, bestSliders.researchResources - boost / 2);
    bestSliders.shipResources = Math.max(0, bestSliders.shipResources - boost / 2);
    bestSliders.focus = 'industryResources' as SliderKey;
  }

  // Critical pollution: force eco
  const effectiveMaxPop = planet.max_pop - planet.pollution / 10;
  if (effectiveMaxPop < planet.max_pop * 0.5) {
    bestSliders.ecoResources = 60;
    bestSliders.shipResources = 5;
    bestSliders.defenseResources = 5;
    bestSliders.industryResources = 10;
    bestSliders.researchResources = 20;
    bestSliders.focus = 'ecoResources' as SliderKey;
  }

  // Ensure sum is exactly 100
  const sum = bestSliders.shipResources + bestSliders.defenseResources +
    bestSliders.industryResources + bestSliders.ecoResources + bestSliders.researchResources;
  const diff = 100 - sum;
  if (Math.abs(diff) > 0.01) {
    bestSliders.researchResources += diff;
  }

  // Enforce minimum research allocation (20%) to prevent research starvation
  if (bestSliders.researchResources < 20) {
    let borrow = 20 - bestSliders.researchResources;
    const shipSurplus = Math.min(borrow, bestSliders.shipResources - 5);
    bestSliders.shipResources -= shipSurplus;
    borrow -= shipSurplus;
    if (borrow > 0) {
      const defSurplus = Math.min(borrow, bestSliders.defenseResources);
      bestSliders.defenseResources -= defSurplus;
      borrow -= defSurplus;
    }
    if (borrow > 0 && bestSliders.industryResources > 10) {
      const indSurplus = Math.min(borrow, bestSliders.industryResources - 10);
      bestSliders.industryResources -= indSurplus;
    }
    bestSliders.researchResources = 20;
  }

  return bestSliders;
}

/**
 * Generate planet slider actions for all owned planets.
 */
export function getPlanetSliderActions(state: AiGameState): SetPlanetSlidersAction[] {
  const actions: SetPlanetSlidersAction[] = [];

  for (const planet of Object.values(state.planets)) {
    if (planet.owner_id !== state.player.id) continue;

    const sliders = optimizePlanetSliders(planet, state.player, state);

    // Only emit action if values differ
    if (
      Math.abs(planet.shipResources - sliders.shipResources) > 0.1 ||
      Math.abs(planet.defenseResources - sliders.defenseResources) > 0.1 ||
      Math.abs(planet.industryResources - sliders.industryResources) > 0.1 ||
      Math.abs(planet.ecoResources - sliders.ecoResources) > 0.1 ||
      Math.abs(planet.researchResources - sliders.researchResources) > 0.1
    ) {
      actions.push({
        type: 'setPlanetSliders',
        planetId: planet.id,
        shipResources: sliders.shipResources,
        defenseResources: sliders.defenseResources,
        industryResources: sliders.industryResources,
        ecoResources: sliders.ecoResources,
        researchResources: sliders.researchResources,
        focus: sliders.focus,
      });
    }
  }

  return actions;
}
