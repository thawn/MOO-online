import { isEnvironmentColonizable, effectiveMaxPop } from '@mooo/shared';
import type {
  AiGameState,
  BuildShipAction,
  MoveShipAction,
  ColonizeAction,
  LandColonistsAction,
  CreateShipDesignAction,
} from './types.js';
import {
  getStarsById,
  getOwnedStarIds,
  getBuildQueueForStar,
  designExists,
  starDistance,
  getHomeworldStarId,
  getReachableStarIds,
  isExpansionPhase,
  getEnemyArmedStarIds,
} from './scoring.js';
import { getExploredStarIds, findPlanetById, getShipStarId, sortNonFtlFirst } from './helpers.js';
import { assessInvasionFeasibility } from './combatEstimate.js';

interface AiShipDesign {
  name: string;
  hullSize: string;
  components: string[];
}

/** Default ship designs the AI should create */
const AI_DESIGNS: AiShipDesign[] = [
  { name: 'AI Scout', hullSize: 'tiny', components: ['ftl_drive'] },
  { name: 'AI Colony Ship', hullSize: 'small', components: ['ftl_drive', 'colony_base'] },
  { name: 'AI Fighter', hullSize: 'small', components: ['ftl_drive', 'weapon_laser'] },
  { name: 'AI Transport', hullSize: 'small', components: ['ftl_drive', 'colony_pod'] },
  { name: 'AI Troop Transport', hullSize: 'small', components: ['ftl_drive', 'troop_pod'] },
];

/** GDP target for homeworld before expanding */
const _HOMELAND_GDP_TARGET = 76;

/** Check if a component requires a tech that the player hasn't researched */
function canBuildDesign(state: AiGameState, design: AiShipDesign): boolean {
  const compMap = new Map(state.shipComponents.map((c) => [c.name, c]));
  for (const comp of design.components) {
    const compConfig = compMap.get(comp);
    if (!compConfig) continue;
    if (
      compConfig.tech_name &&
      !state.research.researchedTechNames.includes(compConfig.tech_name)
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Create ship designs that the AI needs but doesn't have yet.
 */
export function getCreateDesignActions(state: AiGameState): CreateShipDesignAction[] {
  const actions: CreateShipDesignAction[] = [];
  const expansion = isExpansionPhase(state);

  for (const design of AI_DESIGNS) {
    if (designExists(state, design.name)) continue;
    if (!canBuildDesign(state, design)) continue;
    if (expansion && design.components.some((c) => c.includes('weapon'))) continue;
    actions.push({
      type: 'createShipDesign',
      name: design.name,
      hullSize: design.hullSize,
      components: design.components,
    });
  }

  return actions;
}

/**
 * Score a planet for colonization. Higher = more desirable.
 * Returns -Infinity for non-colonizable environments.
 */
export function scoreColonizePlanet(
  planet: {
    id: number;
    star_id: number;
    max_pop: number;
    environment: string;
    special: string;
    owner_id: number | null;
  },
  player: AiGameState['player']
): number {
  if (planet.owner_id !== null) return -Infinity;
  if (!isEnvironmentColonizable(planet.environment, player)) return -Infinity;

  let score = 0;
  score += planet.max_pop * 2;

  // Prefer optimal environment
  if (planet.environment === player.optimal_env) {
    score += 50;
  }

  // Bonus for specials
  const specials = planet.special
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (specials.length > 1) {
    score += specials.length * 10;
  }

  return score;
}

/** Gather all scored colonizable targets across explored planets */
function getColonizableTargets(
  state: AiGameState
): Array<{ planetId: number; starId: number; score: number }> {
  const targets: Array<{ planetId: number; starId: number; score: number }> = [];

  for (const [, planet] of Object.entries(state.exploredPlanets)) {
    const s = scoreColonizePlanet(planet, state.player);
    if (s > -Infinity && s > 0) {
      targets.push({ planetId: planet.id, starId: planet.star_id, score: s });
    }
  }

  targets.sort((a, b) => b.score - a.score);
  return targets;
}

/** Score a planet for invasion. Higher = more desirable target. */
export function scoreInvadePlanet(
  planet: {
    id: number;
    star_id: number;
    max_pop: number;
    population: number;
    owner_id: number | null;
    defense: number;
  },
  player: AiGameState['player'],
  state?: AiGameState
): number {
  if (planet.owner_id === null || planet.owner_id === player.id) return -Infinity;

  let score = 0;
  score += planet.max_pop * 3 + planet.population * 2;
  score -= (planet.defense ?? 0) * 25;

  if (state && state.warState === 'war') {
    score *= 1.5;
  }

  return score;
}

/** Gather all scored enemy-owned invasion targets */
function getInvasionTargets(
  state: AiGameState
): Array<{ planetId: number; starId: number; score: number }> {
  const targets: Array<{ planetId: number; starId: number; score: number }> = [];

  // Build set of star IDs where AI has armed ships present
  const aiArmedStars = new Set<number>();
  for (const ship of state.ships) {
    const design = ship.design as { components: string[] } | undefined;
    if (!design?.components.some((c: string) => c.includes('weapon'))) continue;
    if (ship.location_type === 'star') {
      aiArmedStars.add(ship.location_id);
    } else if (ship.location_type === 'planet') {
      const p = findPlanetById(state, ship.location_id);
      if (p) aiArmedStars.add(p.star_id);
    }
  }

  const seenPlanets = new Set<number>();

  const processPlanet = (planet: {
    id: number;
    star_id: number;
    max_pop: number;
    population: number;
    owner_id: number | null;
    defense: number;
  }) => {
    if (planet.owner_id === null || planet.owner_id === state.player.id) return;
    if (seenPlanets.has(planet.id)) return;
    seenPlanets.add(planet.id);

    const s = scoreInvadePlanet(planet, state.player, state);
    if (s === -Infinity) return;

    // Use actual combat feasibility — block suicidal invasions entirely
    const assessment = assessInvasionFeasibility(state, planet.id);
    if (assessment.isSuicidal) return;

    let adjustedScore = s + assessment.attackerSurvivors * 10;
    if (!assessment.viable) {
      adjustedScore -= 200;
    }

    targets.push({ planetId: planet.id, starId: planet.star_id, score: adjustedScore });
  };

  for (const [, planet] of Object.entries(state.planets)) {
    processPlanet(planet);
  }

  for (const [, planet] of Object.entries(state.exploredPlanets)) {
    processPlanet(planet);
  }

  targets.sort((a, b) => b.score - a.score);
  return targets;
}

/**
 * Determine ship movement actions for the AI.
 */
export function getMovementActions(state: AiGameState): MoveShipAction[] {
  const actions: MoveShipAction[] = [];
  const starsById = getStarsById(state);
  const ownedStarIds = getOwnedStarIds(state);
  const _maxRange = state.player.max_ship_range;
  const reachableStarIds = getReachableStarIds(state);

  // Track which ships have been assigned a task
  const usedShipIds = new Set<number>();

  // Get colonizable targets for colony ships
  const targets = getColonizableTargets(state);
  // Track which planets have been assigned to a ship this turn to avoid double-assigning
  const assignedPlanetIds = new Set<number>();

  // 1. Colony ships: send to star with best colonizable planet in reachable area
  // Prefer non-FTL colony bases so they're used up first at the current star
  const colonyShips = state.ships
    .filter((s) => {
      if (usedShipIds.has(s.id) || s.location_type === 'transit') return false;
      const design = s.design as { components: string[] } | undefined;
      return design?.components.includes('colony_base');
    })
    .sort((a, b) => sortNonFtlFirst(a, b));

  for (const ship of colonyShips) {
    const shipStarId = getShipStarId(state, ship);
    if (!shipStarId) continue;
    const shipStar = starsById.get(shipStarId);
    if (!shipStar) continue;

    // Find best reachable, unassigned target. Sort by:
    // 1. Prefer completely uncolonized stars (no AI planets)
    // 2. Among those, pick nearest to minimize transit time
    const reachableUnassigned = targets.filter(
      (t) => reachableStarIds.has(t.starId) && !assignedPlanetIds.has(t.planetId)
    );
    // Sort: prefer unowned stars first, then by distance (nearest first)
    reachableUnassigned.sort((a, b) => {
      const aOwned = ownedStarIds.has(a.starId) ? 0 : 1;
      const bOwned = ownedStarIds.has(b.starId) ? 0 : 1;
      if (aOwned !== bOwned) return bOwned - aOwned;
      const aDist = starDistance(shipStar, starsById.get(a.starId)!);
      const bDist = starDistance(shipStar, starsById.get(b.starId)!);
      return aDist - bDist;
    });
    const bestTarget = reachableUnassigned[0];

    let destStarId: number | null = bestTarget?.starId ?? null;
    let destPlanetId: number | null = null;

    // If the target is at the same star, move directly to the planet
    if (destStarId && destStarId === shipStarId) {
      destPlanetId = bestTarget!.planetId;
    }

    // If no colonizable target, send to nearest unexplored star instead (skip armed enemy stars)
    if (!destStarId) {
      const exploredStarIds = getExploredStarIds(state);
      const armedEnemyStarIds = getEnemyArmedStarIds(state);
      const unexploredReachable = state.stars.filter(
        (s) =>
          !exploredStarIds.has(s.id) && reachableStarIds.has(s.id) && !armedEnemyStarIds.has(s.id)
      );
      if (unexploredReachable.length > 0) {
        // Sort by distance, pick nearest
        unexploredReachable.sort((a, b) => starDistance(shipStar, a) - starDistance(shipStar, b));
        destStarId = unexploredReachable[0].id;
      }
    }

    if (destStarId) {
      if (destPlanetId) {
        actions.push({
          type: 'moveShip',
          shipId: ship.id,
          destPlanetId,
        });
      } else {
        actions.push({
          type: 'moveShip',
          shipId: ship.id,
          destStarId,
        });
      }
      if (bestTarget) assignedPlanetIds.add(bestTarget.planetId);
      usedShipIds.add(ship.id);
    }
  }

  // 2. Colonist transports: send to homeworld star if there are low-pop planets there
  // Prefer non-FTL transports so they're used up first at the current star
  const transportShips = state.ships
    .filter((s) => {
      if (usedShipIds.has(s.id) || s.location_type === 'transit') return false;
      const design = s.design as { components: string[] } | undefined;
      return design?.components.includes('colony_pod');
    })
    .sort((a, b) => sortNonFtlFirst(a, b));

  const homeworldStarId = getHomeworldStarId(state);
  if (homeworldStarId) {
    const lowPopOwnedPlanets = Object.values(state.planets).filter(
      (p) => p.star_id === homeworldStarId && p.owner_id === state.player.id && p.population < 1
    );

    for (const ship of transportShips) {
      if (lowPopOwnedPlanets.length === 0) break;
      const shipStarId = getShipStarId(state, ship);

      if (shipStarId && shipStarId !== homeworldStarId && reachableStarIds.has(homeworldStarId)) {
        actions.push({
          type: 'moveShip',
          shipId: ship.id,
          destStarId: homeworldStarId,
        });
        usedShipIds.add(ship.id);
      } else if (shipStarId === homeworldStarId) {
        usedShipIds.add(ship.id);
      }
    }
  }

  // 3. Troop transports: send to enemy-owned planets for invasion
  // Prefer non-FTL troop transports so they're used up first at the current star
  const troopTransports = state.ships
    .filter((s) => {
      if (usedShipIds.has(s.id) || s.location_type === 'transit') return false;
      const design = s.design as { components: string[] } | undefined;
      return design?.components.includes('troop_pod');
    })
    .sort((a, b) => sortNonFtlFirst(a, b));

  const invasionTargets = getInvasionTargets(state);
  const assignedInvasionPlanets = new Set<number>();

  for (const ship of troopTransports) {
    const shipStarId = getShipStarId(state, ship);
    if (!shipStarId) continue;
    const shipStar = starsById.get(shipStarId);
    if (!shipStar) continue;

    // Find best reachable, unassigned invasion target
    const reachableTargets = invasionTargets.filter(
      (t) => reachableStarIds.has(t.starId) && !assignedInvasionPlanets.has(t.planetId)
    );
    // Sort by distance to ship, nearest first
    reachableTargets.sort((a, b) => {
      const aDist = starDistance(shipStar, starsById.get(a.starId)!);
      const bDist = starDistance(shipStar, starsById.get(b.starId)!);
      return aDist - bDist;
    });
    const bestTarget = reachableTargets[0];

    if (bestTarget) {
      const destStarId = bestTarget.starId;
      if (destStarId === shipStarId) {
        actions.push({
          type: 'moveShip',
          shipId: ship.id,
          destPlanetId: bestTarget.planetId,
        });
      } else {
        actions.push({
          type: 'moveShip',
          shipId: ship.id,
          destStarId,
        });
      }
      assignedInvasionPlanets.add(bestTarget.planetId);
      usedShipIds.add(ship.id);
    }
  }

  // 4. Warships: move toward enemy ships to engage, escort troop transports,
  // and establish blockades at enemy systems
  const warships = state.ships.filter((s) => {
    if (usedShipIds.has(s.id) || s.location_type === 'transit') return false;
    const design = s.design as { components: string[] } | undefined;
    return design?.components.some((c: string) => c.includes('weapon'));
  });

  // Build set of star IDs where troop transports are headed (escort priority)
  const escortStarIds = new Set<number>();
  for (const ship of state.ships) {
    const design = ship.design as { components: string[] } | undefined;
    if (design?.components.includes('troop_pod') && ship.location_type === 'transit') {
      if (ship.dest_star_id != null) escortStarIds.add(ship.dest_star_id);
    }
  }

  // Build set of star IDs where enemy ships are detected
  const enemyStarIds = new Set<number>();
  for (const eship of state.detectedEnemyShips) {
    if (eship.location_type === 'star') {
      enemyStarIds.add(eship.location_id);
    } else if (eship.location_type === 'planet') {
      const ep = findPlanetById(state, eship.location_id);
      if (ep) enemyStarIds.add(ep.star_id);
    }
  }

  for (const ship of warships) {
    const shipStarId = getShipStarId(state, ship);
    if (!shipStarId) continue;
    const shipStar = starsById.get(shipStarId);
    if (!shipStar) continue;

    let bestDestStar: (typeof state.stars)[0] | null = null;
    let bestDist = Infinity;

    // Priority 1: escort — stars where troop transports are headed
    for (const escortId of escortStarIds) {
      if (escortId === shipStarId) continue;
      if (!reachableStarIds.has(escortId)) continue;
      const target = starsById.get(escortId);
      if (!target) continue;
      const dist = starDistance(shipStar, target);
      if (dist < bestDist) {
        bestDist = dist;
        bestDestStar = target;
      }
    }

    // Priority 2: engage — stars with detected enemy ships
    if (!bestDestStar || bestDist > 10) {
      for (const enId of enemyStarIds) {
        if (enId === shipStarId) continue;
        if (!reachableStarIds.has(enId)) continue;
        const target = starsById.get(enId);
        if (!target) continue;
        const dist = starDistance(shipStar, target);
        if (dist < bestDist) {
          bestDist = dist;
          bestDestStar = target;
        }
      }
    }

    if (bestDestStar) {
      actions.push({
        type: 'moveShip',
        shipId: ship.id,
        destStarId: bestDestStar.id,
      });
      usedShipIds.add(ship.id);
    }
  }

  // 5. Scouts: send to explore reachable unexplored stars, or
  // to nearest unowned star with colonizable planets
  const scouts = state.ships.filter((s) => {
    if (usedShipIds.has(s.id) || s.location_type === 'transit') return false;
    const design = s.design as { components: string[] } | undefined;
    return (
      design?.components.includes('ftl_drive') &&
      !design?.components.includes('colony_base') &&
      !design?.components.includes('colony_pod') &&
      !design?.components.includes('troop_pod')
    );
  });

  // Build set of explored star IDs
  const exploredStarIds = getExploredStarIds(state);

  // Stars the player already has ships at or owns
  const playerStars = new Set<number>(ownedStarIds);
  for (const ship of state.ships) {
    if (ship.location_type === 'star') playerStars.add(ship.location_id);
    if (ship.location_type === 'transit') {
      if (ship.dest_star_id != null) playerStars.add(ship.dest_star_id);
    }
  }

  for (const ship of scouts) {
    const currentStarId =
      ship.location_type === 'star'
        ? ship.location_id
        : ship.location_type === 'planet'
          ? starsById.get(ship.location_id)?.id
          : null;
    if (!currentStarId) continue;
    const currentStar = starsById.get(currentStarId);
    if (!currentStar) continue;

    // Build set of star IDs where enemy armed ships are detected
    const armedEnemyStarIds = getEnemyArmedStarIds(state);

    // First priority: nearest unexplored star (skip armed enemy stars)
    let bestDest: (typeof state.stars)[0] | null = null;
    let bestDist = Infinity;
    const unexploredReachable = state.stars.filter(
      (s) =>
        !exploredStarIds.has(s.id) && reachableStarIds.has(s.id) && !armedEnemyStarIds.has(s.id)
    );
    for (const star of unexploredReachable) {
      const dist = starDistance(currentStar, star);
      if (dist < bestDist) {
        bestDist = dist;
        bestDest = star;
      }
    }

    // Second priority: nearest unowned star with colonizable planets that no other player ship is heading to (skip armed enemy stars)
    if (!bestDest) {
      const unownedReachable = state.stars.filter(
        (s) =>
          !ownedStarIds.has(s.id) &&
          !playerStars.has(s.id) &&
          reachableStarIds.has(s.id) &&
          !armedEnemyStarIds.has(s.id)
      );
      for (const star of unownedReachable) {
        // Check if this star has any colonizable planets
        const hasColonizable = Object.values(state.exploredPlanets).some(
          (p) =>
            p.star_id === star.id &&
            p.owner_id === null &&
            isEnvironmentColonizable(p.environment, state.player)
        );
        if (!hasColonizable) continue;
        const dist = starDistance(currentStar, star);
        if (dist < bestDist) {
          bestDist = dist;
          bestDest = star;
        }
      }
    }

    if (bestDest) {
      actions.push({
        type: 'moveShip',
        shipId: ship.id,
        destStarId: bestDest.id,
      });
      usedShipIds.add(ship.id);
      playerStars.add(bestDest.id);
    }
  }

  return actions;
}

/**
 * Get all colonizable planets in a given star system.
 */
function getColonizablePlanetsAtStar(
  state: AiGameState,
  starId: number
): Array<{ id: number; max_pop: number }> {
  const result: Array<{ id: number; max_pop: number }> = [];

  // Check exploredPlanets (unowned planets)
  for (const [, planet] of Object.entries(state.exploredPlanets)) {
    if (planet.star_id === starId && planet.owner_id === null) {
      if (isEnvironmentColonizable(planet.environment, state.player)) {
        result.push({ id: planet.id, max_pop: planet.max_pop });
      }
    }
  }
  return result;
}

/**
 * Determine ship build actions based on expansion phase.
 */
/**
 * Check whether every owned planet has industry at or above max_industry.
 * The AI should not build non-essential ships until industry is maxed out
 * on all planets, since industry capacity determines GDP and production output.
 */
function allIndustryMaxed(state: AiGameState): boolean {
  return Object.values(state.planets).every(
    (p) =>
      p.owner_id !== state.player.id ||
      p.stats.max_industry === 0 ||
      p.industry >= p.stats.max_industry
  );
}

export function getBuildActions(state: AiGameState): BuildShipAction[] {
  const actions: BuildShipAction[] = [];
  const ownedStarIds = getOwnedStarIds(state);
  const turn = state.turn;
  const homeworldStarId = getHomeworldStarId(state);
  const reachableStarIds = getReachableStarIds(state);

  // Industry must be maxed on all owned planets before building most ships.
  // Colony bases are exempt because they unlock new GDP-producing planets.
  const industryMaxed = allIndustryMaxed(state);

  // Find available designs
  const availableDesigns = state.shipDesigns.filter((d) => {
    if (d.owner_id !== state.player.id) return false;
    return true;
  });

  const colonyDesigns = availableDesigns.filter((d) =>
    d.components.some((c) => c === 'colony_base')
  );
  const scoutDesigns = availableDesigns.filter(
    (d) =>
      !d.components.some((c) => c === 'colony_base') &&
      !d.components.some((c) => c === 'colony_pod') &&
      d.components.some((c) => c === 'ftl_drive')
  );
  const warDesigns = availableDesigns.filter((d) => d.components.some((c) => c.includes('weapon')));
  const transportDesigns = availableDesigns.filter((d) =>
    d.components.some((c) => c === 'colony_pod')
  );
  const colonyBaseDesign = availableDesigns.find(
    (d) =>
      d.components.some((c) => c === 'colony_base') && !d.components.some((c) => c === 'ftl_drive')
  );

  // Limit: max 3 items in queue per star to allow faster build throughput
  const maxQueueItems = 3;
  const buildAtStar = new Map<number, number>();
  for (const starId of ownedStarIds) {
    buildAtStar.set(starId, getBuildQueueForStar(state, starId).length);
  }

  // Compute total homeworld GDP
  let homeworldGDP = 0;
  if (homeworldStarId) {
    for (const [, p] of Object.entries(state.planets)) {
      if (p.star_id === homeworldStarId && p.owner_id === state.player.id) {
        homeworldGDP += p.stats.current_gdp;
      }
    }
  }

  // Count active colony ships (FTL-capable, at star or planet, not in transit)
  const activeColonyShips = state.ships.filter((s) => {
    const design = s.design as { components: string[] } | undefined;
    return (
      design?.components.some((c) => c === 'colony_base') &&
      design?.components.some((c) => c === 'ftl_drive') &&
      s.location_type !== 'transit'
    );
  }).length;

  // Count FTL colony ships in build queue
  let queuedColonyShips = 0;
  const colonyShipDesigns = colonyDesigns.filter((d) =>
    d.components.some((c) => c === 'ftl_drive')
  );
  for (const [, queue] of Object.entries(state.shipBuildQueues)) {
    for (const item of queue) {
      if (colonyShipDesigns.some((d) => d.id === item.design_id)) {
        queuedColonyShips++;
      }
    }
  }

  // Count reachable colonizable targets at external (unowned) stars
  const reachableTargets = getColonizableTargets(state).filter(
    (t) => reachableStarIds.has(t.starId) && t.starId !== homeworldStarId
  );

  // ── Build phase priority (highest to lowest) ──
  // 1. Colony bases (stationary, cheapest) for planets at owned stars
  // 2. Colony ships (FTL) for external expansion targets
  // 3. Transports for pop boosting
  // Colony bases are #1 — cheaper, enable immediate GDP growth.
  // Stops per-star when all colonizable planets in that system are colonized.
  // Colony ships are primarily for completely uncolonized star systems.

  // Count total colonizable at owned stars and at reachable external stars
  const colonizableAtOwnedStars = [...ownedStarIds].reduce((sum: number, sid: number) => {
    return sum + getColonizablePlanetsAtStar(state, sid).length;
  }, 0);
  const _hasColonizationNeeds = reachableTargets.length > 0 || colonizableAtOwnedStars > 0;

  // ── Colony bases (stationary, per owned star) — highest priority ──
  // Hard limit: exactly as many colony bases as uncolonized planets with
  // colonizable environments at each owned star.
  if (colonyBaseDesign) {
    for (const ownedStarId of ownedStarIds) {
      const colonizableAtStar = getColonizablePlanetsAtStar(state, ownedStarId);
      const targetBasesAtStar = colonizableAtStar.length;
      if (targetBasesAtStar === 0) continue;

      // Count active colony bases at this star
      let activeAtStar = 0;
      for (const ship of state.ships) {
        const design = ship.design as { components: string[] } | undefined;
        if (
          design?.components.includes('colony_base') &&
          !design?.components.includes('ftl_drive') &&
          ship.location_type !== 'transit'
        ) {
          if (ship.location_type === 'star' && ship.location_id === ownedStarId) {
            activeAtStar++;
          } else if (ship.location_type === 'planet') {
            const planet = findPlanetById(state, ship.location_id);
            if (planet?.star_id === ownedStarId) activeAtStar++;
          }
        }
      }

      // Count queued colony bases at this star
      const queuedAtStar = getBuildQueueForStar(state, ownedStarId).filter(
        (item) => colonyBaseDesign.id === item.design_id
      ).length;

      let capacityAtStar = activeAtStar + queuedAtStar;
      const toBuild = targetBasesAtStar - capacityAtStar;

      for (let i = 0; i < toBuild; i++) {
        if ((buildAtStar.get(ownedStarId) ?? 0) >= maxQueueItems) break;
        actions.push({
          type: 'buildShip',
          starId: ownedStarId,
          designId: colonyBaseDesign.id,
        });
        buildAtStar.set(ownedStarId, (buildAtStar.get(ownedStarId) ?? 0) + 1);
      }
    }
  }

  // ── Colony ships (FTL) for external expansion — fill remaining queue capacity ──
  // Skip non-colony-base builds until all owned planets have maxed industry.
  // Colony ships are exempt since they enable new GDP-producing planets.
  const isAtWar = state.warState === 'war';
  let totalColonyCapacity = activeColonyShips + queuedColonyShips;
  // Build colony ships when there are external colonizable targets,
  // planets at owned stars needing colony ships, or unexplored stars to scout.
  // During war, continue building colony ships at a reduced rate to maintain
  // expansion pressure without starving military production.
  const externalUncolonized = getColonizableTargets(state).filter(
    (t: { starId: number }) => reachableStarIds.has(t.starId) && !ownedStarIds.has(t.starId)
  ).length;
  const needsExpansion = externalUncolonized > 0 || colonizableAtOwnedStars > 0;
  // Build enough colony ships for all external targets + buffer for transit overlap
  const neededColonyShips = Math.max(
    externalUncolonized + colonizableAtOwnedStars + 2,
    needsExpansion ? 3 : 0
  );
  const warColonyCap = isAtWar ? 2 : 0;
  const effectiveNeeded = isAtWar ? Math.min(neededColonyShips, warColonyCap) : neededColonyShips;
  if (needsExpansion && effectiveNeeded > 0 && totalColonyCapacity < effectiveNeeded) {
    const colonyDesign = colonyShipDesigns[0];
    if (colonyDesign && totalColonyCapacity < effectiveNeeded) {
      for (const starId of ownedStarIds) {
        if (totalColonyCapacity >= effectiveNeeded) break;
        if ((buildAtStar.get(starId) ?? 0) >= maxQueueItems) continue;
        actions.push({
          type: 'buildShip',
          starId,
          designId: colonyDesign.id,
        });
        buildAtStar.set(starId, (buildAtStar.get(starId) ?? 0) + 1);
        totalColonyCapacity++;
      }
    }
  }

  // If industry isn't maxed on all planets, stop here — only colony
  // bases and colony ships were built above.  Warships, troop transports,
  // colonist transports, and scouts all wait until industry is maxed.
  if (!industryMaxed) {
    return actions;
  }

  // ── Offensive builds: warships and troop transports ──
  // Build as soon as opponents are detected (!isExpansionPhase), even if
  // colonization is still ongoing. Warships protect the growing empire
  // and clear systems for invasion. Troop transports occupy planets.
  const postExpansion = !isExpansionPhase(state);
  const troopTransportDesign = availableDesigns.find((d) =>
    d.components.some((c) => c === 'troop_pod')
  );

  if (postExpansion && troopTransportDesign) {
    // In war: always build troop transports if any invasion targets exist
    // In peace: skip if at war state (we lose planets next turn anyway)
    if (isAtWar || state.warState === 'alert') {
      let activeTroopShips = state.ships.filter(
        (s) =>
          (s.design as { components: string[] } | undefined)?.components.includes('troop_pod') &&
          s.location_type !== 'transit'
      ).length;

      const reachableInvasionTargets = getInvasionTargets(state).filter((t) =>
        reachableStarIds.has(t.starId)
      ).length;
      const neededTroopShips = Math.max(
        2,
        reachableInvasionTargets,
        state.warState === 'war' ? 5 : 2
      );
      if (activeTroopShips < neededTroopShips) {
        for (const starId of ownedStarIds) {
          if (activeTroopShips >= neededTroopShips) break;
          if ((buildAtStar.get(starId) ?? 0) >= maxQueueItems) continue;
          actions.push({
            type: 'buildShip',
            starId,
            designId: troopTransportDesign.id,
          });
          buildAtStar.set(starId, (buildAtStar.get(starId) ?? 0) + 1);
          activeTroopShips++;
        }
      }
    } else if (getInvasionTargets(state).length > 0) {
      let activeTroopShips = state.ships.filter(
        (s) =>
          (s.design as { components: string[] } | undefined)?.components.includes('troop_pod') &&
          s.location_type !== 'transit'
      ).length;

      const reachableInvasionTargets = getInvasionTargets(state).filter((t) =>
        reachableStarIds.has(t.starId)
      ).length;
      const neededTroopShips = Math.max(2, reachableInvasionTargets);
      if (activeTroopShips < neededTroopShips) {
        for (const starId of ownedStarIds) {
          if (activeTroopShips >= neededTroopShips) break;
          if ((buildAtStar.get(starId) ?? 0) >= maxQueueItems) continue;
          actions.push({
            type: 'buildShip',
            starId,
            designId: troopTransportDesign.id,
          });
          buildAtStar.set(starId, (buildAtStar.get(starId) ?? 0) + 1);
          activeTroopShips++;
        }
      }
    }
  }

  if (postExpansion) {
    const warDesign = warDesigns[0];
    if (warDesign) {
      let activeWarships = state.ships.filter(
        (s) =>
          (s.design as { components: string[] } | undefined)?.components.some((c: string) =>
            c.includes('weapon')
          ) && s.location_type !== 'transit'
      ).length;

      let queuedWarships = 0;
      for (const [, queue] of Object.entries(state.shipBuildQueues)) {
        for (const item of queue) {
          if (item.design_id === warDesign.id) queuedWarships++;
        }
      }

      const enemyCount = state.detectedEnemyShips.length + state.spottedEnemyShips.length;
      const neededWarships = Math.max(3, Math.max(2, enemyCount) + 2);
      let totalWarCapacity = activeWarships + queuedWarships;

      if (totalWarCapacity < neededWarships) {
        for (const starId of ownedStarIds) {
          if (totalWarCapacity >= neededWarships) break;
          if ((buildAtStar.get(starId) ?? 0) >= maxQueueItems) continue;
          actions.push({
            type: 'buildShip',
            starId,
            designId: warDesign.id,
          });
          buildAtStar.set(starId, (buildAtStar.get(starId) ?? 0) + 1);
          totalWarCapacity++;
        }
      }
    }
  }

  // If colonization or expansion needs exist, skip remaining civilian builds
  if (needsExpansion) {
    return actions;
  }

  // ── Colonist transports for low-pop home planets ──
  const lowPopHomePlanets = Object.values(state.planets).filter(
    (p) => p.star_id === homeworldStarId && p.owner_id === state.player.id && p.population < 1
  );

  if (lowPopHomePlanets.length > 0) {
    const transportDesign = transportDesigns[0];
    if (transportDesign && homeworldStarId) {
      const activeTransports = state.ships.filter(
        (s) =>
          (s.design as { components: string[] } | undefined)?.components.includes('colony_pod') &&
          s.location_type !== 'transit'
      ).length;

      const toBuild = Math.max(0, lowPopHomePlanets.length - activeTransports);
      for (let i = 0; i < toBuild; i++) {
        if (buildAtStar.get(homeworldStarId) ?? 0 >= maxQueueItems) {
          const nextStar = [...ownedStarIds].find(
            (sid) => (buildAtStar.get(sid) ?? 0) < maxQueueItems
          );
          if (!nextStar) break;
          actions.push({
            type: 'buildShip',
            starId: nextStar,
            designId: transportDesign.id,
          });
          buildAtStar.set(nextStar, (buildAtStar.get(nextStar) ?? 0) + 1);
        } else {
          actions.push({
            type: 'buildShip',
            starId: homeworldStarId,
            designId: transportDesign.id,
          });
          buildAtStar.set(homeworldStarId, (buildAtStar.get(homeworldStarId) ?? 0) + 1);
        }
      }
    }
  }

  // ── Scouts: build early game if few scouts exist and unexplored stars reachable ──
  const exploredStarIds = getExploredStarIds(state);

  const unexploredReachable = state.stars.filter(
    (s) => !exploredStarIds.has(s.id) && reachableStarIds.has(s.id)
  );

  if (unexploredReachable.length > 0 && turn < 10) {
    const scoutDesign = scoutDesigns.find((d) => !d.components.some((c) => c.includes('weapon')));
    const activeScouts = state.ships.filter(
      (s) =>
        (s.design as { components: string[] } | undefined)?.components.includes('ftl_drive') &&
        !(s.design as { components: string[] } | undefined)?.components.some((c) =>
          c.includes('weapon')
        ) &&
        s.location_type !== 'transit'
    ).length;

    if (scoutDesign && activeScouts < 2) {
      for (const starId of ownedStarIds) {
        if ((buildAtStar.get(starId) ?? 0) >= maxQueueItems) continue;
        actions.push({
          type: 'buildShip',
          starId,
          designId: scoutDesign.id,
        });
        buildAtStar.set(starId, (buildAtStar.get(starId) ?? 0) + 1);
        break;
      }
    }
  }

  return actions;
}

/**
 * Determine colonization actions.
 */
export function getColonizeActions(state: AiGameState): ColonizeAction[] {
  const actions: ColonizeAction[] = [];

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
      if (planet.star_id === shipStarId && planet.owner_id === null) {
        const score = scoreColonizePlanet(planet, state.player);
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

/**
 * Generate all ship-related actions.
 */
export function getShipActions(
  state: AiGameState
): (
  BuildShipAction | MoveShipAction | ColonizeAction | LandColonistsAction | CreateShipDesignAction
)[] {
  const actions: (
    CreateShipDesignAction | BuildShipAction | MoveShipAction | ColonizeAction | LandColonistsAction
  )[] = [];
  actions.push(...getCreateDesignActions(state));
  actions.push(...getBuildActions(state));
  actions.push(...getColonizeActions(state));
  actions.push(...getLandColonistsActions(state));
  actions.push(...getMovementActions(state));
  return actions;
}
