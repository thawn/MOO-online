import type { Ship, ShipComponent } from '@mooo/shared';
import type { AiGameState, BuildShipAction, MoveShipAction, ColonizeAction, LandColonistsAction, CreateShipDesignAction } from './types.js';
import {
  getStarsById,
  getOwnedStarIds,
  getAdjacentStars,
  getBuildQueueForStar,
  designExists,
  getShipsAtStar,
  getTransitShips,
  starDistance,
} from './scoring.js';

interface AiShipDesign {
  name: string;
  hullSize: string;
  components: string[];
}

/** Default ship designs the AI should create */
const AI_DESIGNS: AiShipDesign[] = [
  { name: 'AI Scout', hullSize: 'tiny', components: ['ftl_drive'] },
  { name: 'AI Fighter', hullSize: 'small', components: ['ftl_drive', 'weapon_laser'] },
  { name: 'AI Transport', hullSize: 'tiny', components: ['ftl_drive', 'colony_pod'] },
];

/** Check if a component requires a tech that the player hasn't researched */
function canBuildDesign(
  state: AiGameState,
  design: AiShipDesign,
): boolean {
  const compMap = new Map(state.shipComponents.map((c) => [c.name, c]));
  for (const comp of design.components) {
    const compConfig = compMap.get(comp);
    if (!compConfig) continue;
    if (compConfig.tech_id && !state.research.researchedTechIds.includes(compConfig.tech_id)) {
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

  for (const design of AI_DESIGNS) {
    if (designExists(state, design.name)) continue;
    if (!canBuildDesign(state, design)) continue;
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
 */
function scoreColonizePlanet(
  planet: {
    id: number;
    star_id: number;
    max_pop: number;
    environment: string;
    special: string;
    owner_id: number | null;
  },
  player: AiGameState['player'],
): number {
  if (planet.owner_id !== null) return -Infinity;

  let score = 0;
  score += planet.max_pop * 2;

  // Prefer optimal environment
  if (planet.environment === player.optimal_env) {
    score += 50;
  }

  // Bonus for specials
  const specials = planet.special.split(',').map((s) => s.trim()).filter(Boolean);
  if (specials.length > 1) {
    score += specials.length * 10;
  }

  return score;
}

/**
 * Determine ship movement actions for the AI.
 */
export function getMovementActions(state: AiGameState): MoveShipAction[] {
  const actions: MoveShipAction[] = [];
  const starsById = getStarsById(state);
  const ownedStarIds = getOwnedStarIds(state);
  const maxRange = state.player.max_ship_range;

  // Track which ships have been assigned a task
  const usedShipIds = new Set<number>();

  // 1. Colony ships: send to best uncolonized planet
  const colonyShips = state.ships.filter((s) => {
    if (usedShipIds.has(s.id)) return false;
    const design = s.design as { components: string[] } | undefined;
    return design?.components.includes('colony_base');
  });

  for (const ship of colonyShips) {
    const currentStarId = ship.location_type === 'star'
      ? ship.location_id
      : ship.location_type === 'planet'
        ? starsById.get(ship.location_id)?.id
        : null;
    if (!currentStarId) continue;

    const currentStar = starsById.get(currentStarId);
    if (!currentStar) continue;

    // Find adjacent unexplored stars or stars with uncolonized planets
    const adjacent = getAdjacentStars(currentStar, state.stars, maxRange);
    for (const adjStar of adjacent) {
      // Check for uncolonized planets at this star
      for (const [planetStrId, planet] of Object.entries(state.exploredPlanets)) {
        if (planet.star_id === adjStar.id && planet.owner_id === null) {
          const score = scoreColonizePlanet(planet, state.player);
          if (score > 0) {
            actions.push({
              type: 'moveShip',
              shipId: ship.id,
              destStarId: adjStar.id,
            });
            usedShipIds.add(ship.id);
            break;
          }
        }
      }
    }
    if (usedShipIds.has(ship.id)) continue;
  }

  // 2. Scouts: send to explore adjacent unexplored stars
  const scouts = state.ships.filter((s) => {
    if (usedShipIds.has(s.id)) return false;
    const design = s.design as { components: string[] } | undefined;
    return design?.components.includes('ftl_drive') &&
           !design?.components.includes('colony_base') &&
           !design?.components.includes('colony_pod');
  });

  for (const ship of scouts) {
    const currentStarId = ship.location_type === 'star'
      ? ship.location_id
      : null;
    if (!currentStarId) continue;

    const currentStar = starsById.get(currentStarId);
    if (!currentStar) continue;

    const exploredStarIds = new Set<number>();
    for (const [, planet] of Object.entries(state.planets)) {
      exploredStarIds.add(planet.star_id);
    }
    for (const [, planet] of Object.entries(state.exploredPlanets)) {
      exploredStarIds.add(planet.star_id);
    }

    const adjacent = getAdjacentStars(currentStar, state.stars, maxRange);
    const unexplored = adjacent.filter((s) => !exploredStarIds.has(s.id));

    if (unexplored.length > 0) {
      let bestDest = unexplored[0];
      let bestScore = -Infinity;
      for (const star of unexplored) {
        const dist = starDistance(currentStar, star);
        const score = -dist;
        if (score > bestScore) {
          bestScore = score;
          bestDest = star;
        }
      }
      actions.push({
        type: 'moveShip',
        shipId: ship.id,
        destStarId: bestDest.id,
      });
      usedShipIds.add(ship.id);
    }
  }

  // 3. Fighters: move toward nearest detected enemy if present
  if (state.detectedEnemyShips.length > 0) {
    const fighters = state.ships.filter((s) => {
      if (usedShipIds.has(s.id)) return false;
      const design = s.design as { components: string[] } | undefined;
      return design?.components.includes('weapon_laser');
    });

    for (const ship of fighters) {
      const currentStarId = ship.location_type === 'star'
        ? ship.location_id
        : null;
      if (!currentStarId) continue;

      const currentStar = starsById.get(currentStarId);
      if (!currentStar) continue;

      let bestEnemyStarId: number | null = null;
      let bestDist = Infinity;
      for (const enemy of state.detectedEnemyShips) {
        if (enemy.location_type === 'star') {
          const enemyStar = starsById.get(enemy.location_id);
          if (enemyStar && currentStar) {
            const dist = starDistance(currentStar, enemyStar);
            if (dist < bestDist && dist <= maxRange) {
              bestDist = dist;
              bestEnemyStarId = enemyStar.id;
            }
          }
        }
      }

      if (bestEnemyStarId) {
        actions.push({
          type: 'moveShip',
          shipId: ship.id,
          destStarId: bestEnemyStarId,
        });
        usedShipIds.add(ship.id);
      }
    }
  }

  return actions;
}

/**
 * Determine ship build actions.
 */
export function getBuildActions(state: AiGameState): BuildShipAction[] {
  const actions: BuildShipAction[] = [];
  const ownedStarIds = getOwnedStarIds(state);
  const turn = state.turn;
  const threatLevel = state.detectedEnemyShips.length > 0;

  // Find available designs
  const availableDesigns = state.shipDesigns.filter((d) => {
    if (!d.is_predefined && d.owner_id !== state.player.id) return false;
    return true;
  });

  // Score designs by purpose
  const colonyDesigns = availableDesigns.filter((d) =>
    d.components.some((c) => c === 'colony_base'),
  );
  const scoutDesigns = availableDesigns.filter((d) =>
    !d.components.some((c) => c === 'colony_base') &&
    !d.components.some((c) => c === 'colony_pod') &&
    d.components.some((c) => c === 'ftl_drive'),
  );
  const warDesigns = availableDesigns.filter((d) =>
    d.components.some((c) => c.includes('weapon')),
  );
  const transportDesigns = availableDesigns.filter((d) =>
    d.components.some((c) => c === 'colony_pod'),
  );

  // Decision logic based on game state
  const ownedCount = Object.values(state.planets).filter(
    (p) => p.owner_id === state.player.id,
  ).length;

  const exploredCount = new Set<number>();
  for (const [, p] of Object.entries(state.planets)) exploredCount.add(p.star_id);
  for (const [, p] of Object.entries(state.exploredPlanets)) exploredCount.add(p.star_id);

  const unexploredStarCount = state.stars.length - exploredCount.size + ownedCount;

  // Limit: max 2 items in queue per star
  const maxQueueItems = 2;
  const buildAtStar = new Map<number, number>();
  for (const starId of ownedStarIds) {
    buildAtStar.set(starId, getBuildQueueForStar(state, starId).length);
  }

  // Colony ships: build if we have uncolonized planets and available colony ships are low
  const activeColonyShips = state.ships.filter((s) =>
    (s.design as { components: string[] } | undefined)?.components.includes('colony_base') &&
    s.location_type !== 'transit',
  ).length;

  const uncolonizedStars = new Set<number>();
  for (const [, p] of Object.entries(state.exploredPlanets)) {
    if (p.owner_id === null) uncolonizedStars.add(p.star_id);
  }

  if (uncolonizedStars.size > 0 && activeColonyShips < uncolonizedStars.size) {
    const colonyDesign = colonyDesigns[0];
    if (colonyDesign) {
      for (const starId of ownedStarIds) {
        if (buildAtStar.get(starId) ?? 0 >= maxQueueItems) continue;
        actions.push({
          type: 'buildShip',
          starId,
          designId: colonyDesign.id,
        });
        buildAtStar.set(starId, (buildAtStar.get(starId) ?? 0) + 1);
        if (activeColonyShips + 1 >= uncolonizedStars.size) break;
      }
    }
  }

  // Scouts: build early game if few scouts exist
  if (turn < 10 && unexploredStarCount > 2) {
    const scoutDesign = scoutDesigns.find((d) => !d.components.some((c) => c.includes('weapon')));
    const activeScouts = state.ships.filter((s) =>
      (s.design as { components: string[] } | undefined)?.components.includes('ftl_drive') &&
      !(s.design as { components: string[] } | undefined)?.components.some((c) => c.includes('weapon')),
    ).length;

    if (scoutDesign && activeScouts < 2) {
      for (const starId of ownedStarIds) {
        if (buildAtStar.get(starId) ?? 0 >= maxQueueItems) continue;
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

  // Warships: build if threatened
  if (threatLevel) {
    const warDesign = warDesigns[0];
    if (warDesign) {
      for (const starId of ownedStarIds) {
        if (buildAtStar.get(starId) ?? 0 >= maxQueueItems) continue;
        actions.push({
          type: 'buildShip',
          starId,
          designId: warDesign.id,
        });
        buildAtStar.set(starId, (buildAtStar.get(starId) ?? 0) + 1);
      }
    }
  }

  // Transports: build if we have planets with low pop
  const lowPopPlanets = Object.values(state.planets).filter(
    (p) => p.owner_id === state.player.id &&
           p.stats.max_industry > 0 &&
           p.population < 0.3 * (p.max_pop > 0 ? p.max_pop : p.stats.max_industry / 5),
  );

  if (lowPopPlanets.length > 0 || (turn > 10 && ownedCount > 2)) {
    const transportDesign = transportDesigns[0];
    if (transportDesign) {
      for (const starId of ownedStarIds) {
        if (buildAtStar.get(starId) ?? 0 >= maxQueueItems) continue;
        actions.push({
          type: 'buildShip',
          starId,
          designId: transportDesign.id,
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
  const starsById = getStarsById(state);

  // Find colony ships at stars with uncolonized planets
  const colonyShips = state.ships.filter((s) => {
    const design = s.design as { components: string[] } | undefined;
    return design?.components.includes('colony_base') &&
           (s.location_type === 'star' || s.location_type === 'planet');
  });

  for (const ship of colonyShips) {
    const shipStarId = ship.location_type === 'star'
      ? ship.location_id
      : ship.location_type === 'planet'
        ? starsById.get(ship.location_id)?.id
        : null;
    if (!shipStarId) continue;

    // Find best uncolonized planet at this star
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
  const starsById = getStarsById(state);

  // Find colony pod ships that could unload
  const podShips = state.ships.filter((s) => {
    const design = s.design as { components: string[] } | undefined;
    return design?.components.includes('colony_pod') &&
           (s.location_type === 'star' || s.location_type === 'planet');
  });

  for (const podShip of podShips) {
    const shipStarId = podShip.location_type === 'star'
      ? podShip.location_id
      : podShip.location_type === 'planet'
        ? starsById.get(podShip.location_id)?.id
        : null;
    if (!shipStarId) continue;

    // Find owned planet at this star with room for pop
    let targetPlanet: { id: number; population: number; max_pop: number; pollution: number } | null = null;
    let bestRoom = -Infinity;

    for (const [, planet] of Object.entries(state.planets)) {
      if (planet.star_id === shipStarId && planet.owner_id === state.player.id) {
        const effectiveMaxPop = planet.max_pop - planet.pollution / 10;
        const room = effectiveMaxPop - planet.population;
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
export function getShipActions(state: AiGameState): (
  BuildShipAction | MoveShipAction | ColonizeAction | LandColonistsAction | CreateShipDesignAction
)[] {
  const actions: (CreateShipDesignAction | BuildShipAction | MoveShipAction | ColonizeAction | LandColonistsAction)[] = [];
  actions.push(...getCreateDesignActions(state));
  actions.push(...getBuildActions(state));
  actions.push(...getColonizeActions(state));
  actions.push(...getLandColonistsActions(state));
  actions.push(...getMovementActions(state));
  return actions;
}
