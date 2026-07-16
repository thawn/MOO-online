import type { SliderKey } from '@mooo/shared';
import type { PlanetWithStats, Player } from '@mooo/shared';
import { computeMinEcoPct, effectiveMaxPop } from '@mooo/shared';
import type { AiGameState, SetPlanetSlidersAction } from './types.js';
import {
  getOwnedStarIds,
  getStarsById,
  starDistance,
  isExpansionPhase,
  hasDetectedTroopShips,
} from './scoring.js';
import { hasReachableColonizablePlanets } from './helpers.js';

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
 * Check if a planet has the inspiring special.
 */
function hasInspiringSpecial(planet: PlanetWithStats): boolean {
  const specials = planet.special.split(',').map((s) => s.trim().toLowerCase());
  return specials.includes('inspiring');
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
  colonizeUrgent: boolean
): number {
  let score = 0;

  const minEco = computeMinEco(planet);
  if (ecoPct < minEco) {
    score -= (minEco - ecoPct) * 50;
  } else {
    score += Math.min(ecoPct - minEco, 20) * 0.5;
  }

  // Inspiring planets skip industry building - they get research bonus instead
  const isInspiringPlanet = hasInspiringSpecial(planet);
  if (!isInspiringPlanet) {
    // Industry building: must reach 100% before ships build.  Aggressive scoring
    // ensures the slider grid search allocates heavily to industry while it's below max.
    const industryRatio =
      planet.stats.max_industry > 0 ? planet.industry / planet.stats.max_industry : 1;
    if (industryRatio < 0.5) {
      score += industryPct * 8 * (0.5 - industryRatio);
    } else if (industryRatio < 0.9) {
      score += industryPct * 4 * (0.9 - industryRatio);
    } else if (industryRatio < 1.0) {
      score += industryPct * 10 * (1.0 - industryRatio);
    }
  }

  // Defense helps in both ground combat (3x troop boost) and space combat
  // (battleship-equivalent orbital defense). Always valuable once expansion
  // phase ends.
  if (noDefense) {
    // Skip defense scoring during expansion phase
  } else if (invasionThreat) {
    // When troop ships are detected, defense is especially valuable.
    const effectiveThreat = Math.max(threatLevel, 0.3);
    score += defensePct * effectiveThreat * 12;
  } else {
    // Base value for orbital defense participation in space combat
    score += defensePct * (1.5 + threatLevel * 4);
  }

  // Inspiring planets: prioritize research from the start, skip industry focus
  if (isInspiringPlanet) {
    // Inspiring planets get 2x research bonus, so we value research more
    // Score research heavily to encourage early research allocation
    score += researchPct * (1 + turn * 0.1);

    // Prioritize eco when population is below max (to maximize growth)
    const popRatio = planet.population / planet.max_pop;
    if (popRatio < 0.8) {
      score += ecoPct * 0.5 * (1 - popRatio);
    } else {
      // Near max pop, eco still matters for pollution control
      score += ecoPct * 0.2;
    }

    // Minimize industry scoring for artifact planets
    score += industryPct * 0.1;
  } else {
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
  }

  // Bonus for large planets (more GDP to allocate)
  const gdpBonus = planet.stats.current_gdp / 100;
  score *= 1 + gdpBonus * 0.1;

  return score;
}

/**
 * Generate optimal slider allocation for a single planet.
 */
export function optimizePlanetSliders(
  planet: PlanetWithStats,
  player: Player,
  state: AiGameState
): Required<
  Pick<
    SetPlanetSlidersAction,
    | 'shipResources'
    | 'defenseResources'
    | 'industryResources'
    | 'ecoResources'
    | 'researchResources'
  >
> & { focus?: string } {
  const isInspiringPlanet = hasInspiringSpecial(planet);
  const minEco = computeMinEco(planet);
  const threatLevel = computeThreatLevel(state);
  const invasionThreat = hasInvasionThreat(state);
  const turn = state.turn;
  const planetMinEco = Math.ceil(minEco);
  const noDefense = isExpansionPhase(state) || getOwnedStarIds(state).size < 3;
  const colonizeUrgent = hasReachableColonizablePlanets(state);

  // Inspiring planets skip industry building and focus on research
  if (isInspiringPlanet) {
    return optimizeInspiringPlanetSliders(
      planet,
      player,
      state,
      planetMinEco,
      noDefense,
      colonizeUrgent
    );
  }

  // Priority order: industry to max, then research/ship depending on threats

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
            planet,
            player,
            ship,
            def,
            ind,
            eco,
            research,
            turn,
            threatLevel,
            noDefense,
            invasionThreat,
            colonizeUrgent
          );
          if (s > bestScore) {
            bestScore = s;
            const focusChoice =
              eco === ecoBase
                ? noDefense
                  ? ('shipResources' as SliderKey)
                  : threatLevel > 0.3
                    ? ('defenseResources' as SliderKey)
                    : ('shipResources' as SliderKey)
                : ('ecoResources' as SliderKey);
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

  // Override: always push industry to max before other spending.
  // Colony ships and bases are allowed during slider optimization, but
  // the ship builder itself won't queue builds until industry is maxed.
  const industryRatio =
    planet.stats.max_industry > 0 ? planet.industry / planet.stats.max_industry : 1;

  if (industryRatio < 1.0) {
    const boost = Math.ceil((1.0 - industryRatio) * 40);
    bestSliders.industryResources = Math.min(bestSliders.industryResources + boost, 60);
    bestSliders.shipResources = Math.max(0, bestSliders.shipResources - boost / 2);
    bestSliders.defenseResources = Math.max(0, bestSliders.defenseResources - boost / 2);
    bestSliders.focus = 'industryResources' as SliderKey;
  }

  // Critical pollution: force eco
  if (effectiveMaxPop(planet) < planet.max_pop * 0.5) {
    bestSliders.ecoResources = 60;
    bestSliders.shipResources = 5;
    bestSliders.defenseResources = 5;
    bestSliders.industryResources = 10;
    bestSliders.researchResources = 20;
    bestSliders.focus = 'ecoResources' as SliderKey;
  }

  // Ensure sum is exactly 100
  const sum =
    bestSliders.shipResources +
    bestSliders.defenseResources +
    bestSliders.industryResources +
    bestSliders.ecoResources +
    bestSliders.researchResources;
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
 * Generate optimal slider allocation for inspiring planets.
 * Inspiring planets skip industry and focus on research (2x bonus).
 */
function optimizeInspiringPlanetSliders(
  planet: PlanetWithStats,
  player: Player,
  state: AiGameState,
  planetMinEco: number,
  noDefense: boolean,
  colonizeUrgent: boolean
): Required<
  Pick<
    SetPlanetSlidersAction,
    | 'shipResources'
    | 'defenseResources'
    | 'industryResources'
    | 'ecoResources'
    | 'researchResources'
  >
> & { focus?: string } {
  const threatLevel = computeThreatLevel(state);
  const turn = state.turn;

  let bestScore = -Infinity;
  let bestSliders = {
    shipResources: 5,
    defenseResources: 5,
    industryResources: 5,
    ecoResources: Math.max(planetMinEco, 25),
    researchResources: 40,
    focus: 'researchResources' as SliderKey,
  };

  // Step through a grid of allocations (inspiring planets don't use industry)
  const ecoBase = Math.max(planetMinEco, 20);
  for (let eco = ecoBase; eco <= Math.min(ecoBase + 20, 50); eco += 5) {
    const remaining = 100 - eco;
    const steps = 10;
    for (let def = 0; def <= remaining; def += Math.max(5, Math.floor(remaining / steps))) {
      const rem2 = remaining - def;
      for (let ship = 0; ship <= rem2; ship += Math.max(5, Math.floor(rem2 / steps))) {
        const research = rem2 - ship;
        if (research < 0 || def < 0 || ship < 0 || eco < 0) continue;
        if (Math.abs(def + ship + eco + research - 100) > 0.1) continue;

        const s = scoreAllocation(
          planet,
          player,
          ship,
          def,
          0,
          eco,
          research,
          turn,
          threatLevel,
          noDefense,
          false,
          colonizeUrgent
        );
        if (s > bestScore) {
          bestScore = s;
          bestSliders = {
            shipResources: ship,
            defenseResources: def,
            industryResources: 5,
            ecoResources: eco,
            researchResources: research,
            focus: 'researchResources' as SliderKey,
          };
        }
      }
    }
  }

  // For inspiring planets, always prioritize research focus
  bestSliders.focus = 'researchResources' as SliderKey;

  // Ensure sum is exactly 100
  const sum =
    bestSliders.shipResources +
    bestSliders.defenseResources +
    bestSliders.industryResources +
    bestSliders.ecoResources +
    bestSliders.researchResources;
  const diff = 100 - sum;
  if (Math.abs(diff) > 0.01) {
    bestSliders.researchResources += diff;
  }

  // Inspiring planets need less minimum research (15% is okay since they're research-focused)
  if (bestSliders.researchResources < 15) {
    let borrow = 15 - bestSliders.researchResources;
    const shipSurplus = Math.min(borrow, bestSliders.shipResources - 5);
    bestSliders.shipResources -= shipSurplus;
    borrow -= shipSurplus;
    if (borrow > 0) {
      const defSurplus = Math.min(borrow, bestSliders.defenseResources);
      bestSliders.defenseResources -= defSurplus;
      borrow -= defSurplus;
    }
    if (borrow > 0 && bestSliders.ecoResources > 20) {
      const ecoSurplus = Math.min(borrow, bestSliders.ecoResources - 20);
      bestSliders.ecoResources -= ecoSurplus;
    }
    bestSliders.researchResources = 15;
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
