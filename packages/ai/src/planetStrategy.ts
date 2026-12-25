import type { SliderKey } from '@mooo/shared';
import type { PlanetWithStats, Player } from '@mooo/shared';
import { computeMinEcoPct, effectiveMaxPop, computeThreatLevel } from '@mooo/shared';
import type { AiGameState, SetPlanetSlidersAction } from './types.js';
import {
  getOwnedStarIds,
  getStarsById,
  isExpansionPhase,
  hasDetectedTroopShips,
  estimateOwnOffensiveFleetPower,
  countQueuedWarships,
  getDesiredWarshipCount,
} from './scoring.js';
import { forEachSliderAllocation, type SliderAllocation } from './gridSearch.js';
import { DEFAULT_AI_CONFIG, type AiConfig } from './config.js';
import { getTreatyBlockedOpponentIds, hasHostileContact, isUnderAttack } from './treaties.js';
import { hasReachableAttractiveColony, isInitialExpansionComplete } from './expansion.js';

/** Compute threat level for the current AI state using the shared helper. */
function computeStateThreatLevel(state: AiGameState): number {
  return computeThreatLevel({
    warState: state.warState,
    detectedEnemyShips: state.detectedEnemyShips,
    spottedEnemyShips: state.spottedEnemyShips,
    ownedStarIds: getOwnedStarIds(state),
    starsById: getStarsById(state),
    ownShipCount: state.ships.length,
  });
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

interface PlanetScoreContext {
  minEco: number;
  isInspiringPlanet: boolean;
  industryRatio: number;
  gdpBonus: number;
  popRatio: number;
}

function computePlanetScoreContext(planet: PlanetWithStats): PlanetScoreContext {
  return {
    minEco: computeMinEco(planet),
    isInspiringPlanet: hasInspiringSpecial(planet),
    industryRatio: planet.stats.max_industry > 0 ? planet.industry / planet.stats.max_industry : 1,
    gdpBonus: planet.stats.current_gdp / 100,
    popRatio: planet.population / planet.max_pop,
  };
}

/**
 * Compute a scoring function for planet slider allocations.
 * Returns a score for a given allocation shape.
 */
function scoreAllocation(
  ctx: PlanetScoreContext,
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
  militaryProductionNeeded: boolean,
  config: AiConfig
): number {
  let score = 0;

  if (ecoPct < ctx.minEco) {
    score -= (ctx.minEco - ecoPct) * 50;
  } else {
    score += Math.min(ecoPct - ctx.minEco, 20) * 0.5;
  }

  // Inspiring planets skip industry building - they get research bonus instead
  if (!ctx.isInspiringPlanet) {
    // Industry building: must reach 100% before ships build. Aggressive scoring
    // ensures the slider grid search allocates heavily to industry while it's below max.
    if (ctx.industryRatio < 0.5) {
      score += industryPct * 8 * config.economy.industryPriority * (0.5 - ctx.industryRatio);
    } else if (ctx.industryRatio < 0.9) {
      score += industryPct * 4 * config.economy.industryPriority * (0.9 - ctx.industryRatio);
    } else if (ctx.industryRatio < 1.0) {
      score += industryPct * 10 * config.economy.industryPriority * (1.0 - ctx.industryRatio);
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
    score += defensePct * effectiveThreat * 12 * config.economy.defenseWeight;
  } else {
    // Base value for orbital defense participation in space combat
    score += defensePct * (1.5 + threatLevel * 4) * config.economy.defenseWeight;
  }

  // Inspiring planets: prioritize research from the start, skip industry focus
  if (ctx.isInspiringPlanet) {
    // Inspiring planets get 2x research bonus, so we value research more
    // Score research heavily to encourage early research allocation
    score += researchPct * (1 + turn * 0.1) * config.economy.researchWeight;

    // Prioritize eco when population is below max (to maximize growth)
    if (ctx.popRatio < 0.8) {
      score += ecoPct * config.economy.ecoGrowthWeight * (1 - ctx.popRatio);
    } else {
      // Near max pop, eco still matters for pollution control
      score += ecoPct * config.economy.ecoSteadyWeight;
    }

    // Minimize industry scoring for artifact planets
    score += industryPct * 0.1;

    if (militaryProductionNeeded) {
      score += shipPct * config.economy.shipWeightMilitary;
    }
  } else {
    // Research: reduced but still active when colonize is urgent
    if (colonizeUrgent) {
      score += researchPct * 1.5 * config.economy.researchWeight;
    } else {
      score += researchPct * (0.5 + turn * 0.05) * config.economy.researchWeight;
    }

    // Ship production: high when colonize is urgent, but balanced with research
    if (colonizeUrgent) {
      score += shipPct * config.economy.shipWeightColonize;
    } else if (militaryProductionNeeded) {
      score += shipPct * config.economy.shipWeightMilitary;
    } else if (turn < config.economy.earlyGameTurns) {
      score += shipPct * config.economy.shipWeightEarly;
    }
  }

  // Bonus for large planets (more GDP to allocate)
  score *= 1 + ctx.gdpBonus * 0.1;

  return score;
}

type SliderActionValues = Required<
  Pick<
    SetPlanetSlidersAction,
    | 'shipResources'
    | 'defenseResources'
    | 'industryResources'
    | 'ecoResources'
    | 'researchResources'
  >
> & { focus?: string };

function toSliderValues(allocation: SliderAllocation, focus: SliderKey): SliderActionValues {
  return {
    shipResources: allocation.ship,
    defenseResources: allocation.defense,
    industryResources: allocation.industry,
    ecoResources: allocation.eco,
    researchResources: allocation.research,
    focus,
  };
}

function enforceMinShipAllocation(
  sliders: SliderActionValues,
  minShipPct: number,
  minResearchPct: number,
  industryFloor: number,
  ecoFloor: number
): void {
  if (sliders.shipResources >= minShipPct) return;
  let need = minShipPct - sliders.shipResources;
  const borrowed = need;

  const take = (available: number) => {
    const amount = Math.min(need, Math.max(0, available));
    need -= amount;
    return amount;
  };

  sliders.defenseResources -= take(sliders.defenseResources);
  sliders.researchResources -= take(sliders.researchResources - minResearchPct);
  sliders.industryResources -= take(sliders.industryResources - industryFloor);
  sliders.ecoResources -= take(sliders.ecoResources - ecoFloor);
  sliders.shipResources += borrowed - need;
}

/**
 * Generate optimal slider allocation for a single planet.
 */
export function optimizePlanetSliders(
  planet: PlanetWithStats,
  _player: Player,
  state: AiGameState,
  config: AiConfig = DEFAULT_AI_CONFIG
): SliderActionValues {
  const ctx = computePlanetScoreContext(planet);
  const threatLevel = computeStateThreatLevel(state);
  const invasionThreat = hasDetectedTroopShips(state, getTreatyBlockedOpponentIds(state, config));
  const turn = state.turn;
  const planetMinEco = Math.ceil(ctx.minEco);
  const noDefense =
    isExpansionPhase(state) ||
    getOwnedStarIds(state).size < config.economy.expansionMinStarsForDefense;
  const colonizeUrgent = hasReachableAttractiveColony(state, config);

  const expansionComplete = isInitialExpansionComplete(state, config);
  const hostileContact = hasHostileContact(state, config);
  const underAttack = isUnderAttack(state);
  const militaryProductionNeeded = expansionComplete || hostileContact || underAttack;
  const ownedWarships = estimateOwnOffensiveFleetPower(state);
  const queuedWarships = countQueuedWarships(state);
  const desiredWarships = getDesiredWarshipCount(state, config);
  const fleetBelowTarget = ownedWarships + queuedWarships < desiredWarships;

  // Inspiring planets skip industry building and focus on research
  if (ctx.isInspiringPlanet) {
    return optimizeInspiringPlanetSliders(
      ctx,
      planetMinEco,
      turn,
      threatLevel,
      noDefense,
      colonizeUrgent,
      militaryProductionNeeded,
      fleetBelowTarget,
      config
    );
  }

  let bestScore = -Infinity;
  let bestSliders: SliderActionValues = {
    shipResources: 5,
    defenseResources: 10,
    industryResources: 25,
    ecoResources: Math.max(planetMinEco, 20),
    researchResources: 40,
    focus: 'researchResources' as SliderKey,
  };

  const ecoBase = Math.max(planetMinEco, 15);
  forEachSliderAllocation(
    {
      ecoBase,
      ecoMax: Math.min(ecoBase + 15, 40),
      includeIndustry: true,
    },
    (allocation) => {
      const s = scoreAllocation(
        ctx,
        allocation.ship,
        allocation.defense,
        allocation.industry,
        allocation.eco,
        allocation.research,
        turn,
        threatLevel,
        noDefense,
        invasionThreat,
        colonizeUrgent,
        militaryProductionNeeded,
        config
      );
      if (s > bestScore) {
        bestScore = s;
        const focusChoice =
          allocation.eco === ecoBase
            ? noDefense
              ? ('shipResources' as SliderKey)
              : threatLevel > 0.3
                ? ('defenseResources' as SliderKey)
                : ('shipResources' as SliderKey)
            : ('ecoResources' as SliderKey);
        bestSliders = toSliderValues(allocation, focusChoice);
      }
    }
  );

  // Override: always push industry to max before other spending.
  // Colony ships and bases are allowed during slider optimization, but
  // the ship builder itself won't queue builds until industry is maxed.
  if (ctx.industryRatio < 1.0) {
    const boost = Math.ceil((1.0 - ctx.industryRatio) * 40 * config.economy.industryPriority);
    bestSliders.industryResources = Math.min(bestSliders.industryResources + boost, 60);
    bestSliders.shipResources = Math.max(0, bestSliders.shipResources - boost / 2);
    bestSliders.defenseResources = Math.max(0, bestSliders.defenseResources - boost / 2);
    bestSliders.focus = 'industryResources' as SliderKey;
  }

  if (militaryProductionNeeded && fleetBelowTarget) {
    enforceMinShipAllocation(
      bestSliders,
      config.economy.minMilitaryShipPct,
      config.economy.minResearchPct,
      10,
      planetMinEco
    );
  }

  if (militaryProductionNeeded) {
    bestSliders.focus =
      !noDefense && threatLevel > 0.3
        ? ('defenseResources' as SliderKey)
        : ('shipResources' as SliderKey);
  }

  // Critical pollution: force eco
  if (effectiveMaxPop(planet) < planet.max_pop * 0.5) {
    bestSliders.ecoResources = config.economy.pollutionEcoForcePct;
    bestSliders.shipResources = 5;
    bestSliders.defenseResources = 5;
    bestSliders.industryResources = 10;
    bestSliders.researchResources = Math.max(0, 100 - config.economy.pollutionEcoForcePct - 20);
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

  // Enforce minimum research allocation to prevent research starvation.
  // Only add what can actually be borrowed so the slider sum stays at 100.
  const minResearch = config.economy.minResearchPct;
  if (bestSliders.researchResources < minResearch) {
    const originalResearch = bestSliders.researchResources;
    let borrow = minResearch - originalResearch;
    const shipFloor =
      militaryProductionNeeded && fleetBelowTarget
        ? Math.max(5, config.economy.minMilitaryShipPct)
        : 5;
    const shipSurplus = Math.max(0, Math.min(borrow, bestSliders.shipResources - shipFloor));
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
      borrow -= indSurplus;
    }
    if (borrow > 0) {
      const ecoFloor = Math.min(bestSliders.ecoResources, Math.ceil(ctx.minEco));
      const ecoSurplus = Math.min(borrow, Math.max(0, bestSliders.ecoResources - ecoFloor));
      bestSliders.ecoResources -= ecoSurplus;
      borrow -= ecoSurplus;
    }
    bestSliders.researchResources = originalResearch + (minResearch - originalResearch - borrow);
  }

  return bestSliders;
}

/**
 * Generate optimal slider allocation for inspiring planets.
 * Inspiring planets skip industry and focus on research (2x bonus).
 */
function optimizeInspiringPlanetSliders(
  ctx: PlanetScoreContext,
  planetMinEco: number,
  turn: number,
  threatLevel: number,
  noDefense: boolean,
  colonizeUrgent: boolean,
  militaryProductionNeeded: boolean,
  fleetBelowTargetOutside: boolean,
  config: AiConfig
): SliderActionValues {
  let bestScore = -Infinity;
  let bestSliders: SliderActionValues = {
    shipResources: 5,
    defenseResources: 5,
    industryResources: 5,
    ecoResources: Math.max(planetMinEco, 25),
    researchResources: 40,
    focus: 'researchResources' as SliderKey,
  };

  const ecoBase = Math.max(planetMinEco, 20);
  forEachSliderAllocation(
    {
      ecoBase,
      ecoMax: Math.min(ecoBase + 20, 50),
      includeIndustry: false,
    },
    (allocation) => {
      const s = scoreAllocation(
        ctx,
        allocation.ship,
        allocation.defense,
        0,
        allocation.eco,
        allocation.research,
        turn,
        threatLevel,
        noDefense,
        false,
        colonizeUrgent,
        militaryProductionNeeded,
        config
      );
      if (s > bestScore) {
        bestScore = s;
        bestSliders = {
          shipResources: allocation.ship,
          defenseResources: allocation.defense,
          industryResources: 5,
          ecoResources: allocation.eco,
          researchResources: allocation.research,
          focus: 'researchResources' as SliderKey,
        };
      }
    }
  );

  if (militaryProductionNeeded && fleetBelowTargetOutside) {
    enforceMinShipAllocation(
      bestSliders,
      config.economy.minMilitaryShipPct,
      config.economy.inspiringMinResearchPct,
      5,
      20
    );
  }

  bestSliders.focus =
    militaryProductionNeeded && (noDefense || threatLevel <= 0.3)
      ? ('shipResources' as SliderKey)
      : ('researchResources' as SliderKey);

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

  // Inspiring planets need less minimum research (they're research-focused)
  const inspiringMinResearch = config.economy.inspiringMinResearchPct;
  if (bestSliders.researchResources < inspiringMinResearch) {
    const originalResearch = bestSliders.researchResources;
    let borrow = inspiringMinResearch - originalResearch;
    const shipFloor =
      militaryProductionNeeded && fleetBelowTargetOutside
        ? Math.max(5, config.economy.minMilitaryShipPct)
        : 5;
    const shipSurplus = Math.max(0, Math.min(borrow, bestSliders.shipResources - shipFloor));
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
      borrow -= ecoSurplus;
    }
    bestSliders.researchResources =
      originalResearch + (inspiringMinResearch - originalResearch - borrow);
  }

  return bestSliders;
}

/**
 * Generate planet slider actions for all owned planets.
 */
export function getPlanetSliderActions(
  state: AiGameState,
  config: AiConfig = DEFAULT_AI_CONFIG
): SetPlanetSlidersAction[] {
  const actions: SetPlanetSlidersAction[] = [];

  for (const planet of Object.values(state.planets)) {
    if (planet.owner_id !== state.player.id) continue;

    const sliders = optimizePlanetSliders(planet, state.player, state, config);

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
