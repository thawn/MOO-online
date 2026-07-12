import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { FleetsRepo } from '../db/repositories/FleetsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';
import { ExploredStarsRepo } from '../db/repositories/ExploredStarsRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { TechLevelCostsRepo } from '../db/repositories/TechLevelCostsRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { PlayerResearchAllocationRepo } from '../db/repositories/PlayerResearchAllocationRepo.js';
import { calculatePlanetStats, calculateResearchOutput, computeVisibleShips, computeTechBonuses, computeVisibleTechIds, resolveTechEffects, getCategoryLevelCost, TECH_CATEGORIES, getMaxLevelForCategory } from '@mooo/shared';
import type { GameStateResponse, PlanetWithStats, ApiResearchState, CompletedTechInfo } from '@mooo/shared';
import type { TechCategory, PlayerCurrentTechLevels, PlayerMaxTechLevels, Tech, CategoryLevelTechs } from '@mooo/shared';


/**
 * Build the full game state response for a given player.
 * Computes planet stats on the fly — never reads/writes a stats column.
 */
export interface VictoryState {
  gameOver: boolean;
  winner: { id: number; name: string } | null;
}

export async function buildGameStateResponse(
  currentPlayerId: number,
  completedTechs: CompletedTechInfo[] = [],
  battles: import('@mooo/shared').BattleReport[] = [],
  victory: VictoryState = { gameOver: false, winner: null },
): Promise<GameStateResponse> {
  const [stars, playerData, ownedPlanets, allNonOwnedPlanets, planetSpecials, starTypes, species, speciesFtlSpeeds, allShips, allShipDesigns, playerShipDesigns, hullSizes, shipComponents, allShipComponents, planetEnvironments, planetSizes] =
    await Promise.all([
      StarsRepo.getAll(),
      PlayersRepo.getKnownDataFor(currentPlayerId),
      PlanetsRepo.getByOwner(currentPlayerId),
      PlanetsRepo.getNotOwnedBy(currentPlayerId),
      GameConfigRepo.getPlanetSpecialBonuses(),
      GameConfigRepo.getStarTypeConfigs(),
      GameConfigRepo.listSpeciesNames(),
      GameConfigRepo.getSpeciesFtlSpeeds(),
      ShipsRepo.getAll(),
      ShipDesignsRepo.getAll(),
      ShipDesignsRepo.getForPlayer(currentPlayerId),
      GameConfigRepo.getHullSizes(),
      GameConfigRepo.getShipComponentsForPlayer(currentPlayerId),
      GameConfigRepo.getShipComponents(),
      GameConfigRepo.getPlanetEnvironments(),
      GameConfigRepo.getPlanetSizes(),
    ]);

  // We need the current player's data to compute stats
  const currentPlayer = playerData.player[currentPlayerId];

  // Compute tech bonuses early for use in planet stats
  const [allTechs, researchedTechIds, galaxyScale, speciesBase, playerFleets] = await Promise.all([
    TechRepo.getAll(),
    PlayerTechsRepo.getPlayerTechs(currentPlayerId),
    GameConfigRepo.getGameConfig('galaxy_scale'),
    GameConfigRepo.getSpeciesBaseValues(currentPlayer.species ?? 'Human'),
    FleetsRepo.getByOwner(currentPlayerId),
  ]);
  const allTechsResolved = resolveTechEffects(allTechs, galaxyScale, speciesBase);
  const researchedTechsForBonuses = allTechsResolved.filter((t) => researchedTechIds.includes(t.id));
  const techBonuses = computeTechBonuses(researchedTechsForBonuses);

  const allPlanets = [...ownedPlanets, ...allNonOwnedPlanets];
  const planetsById = new Map(allPlanets.map((p) => [p.id, p]));

  // Determine which star IDs are currently visible (owned planet or own ship present)
  const currentlyVisibleStarIds = new Set<number>(ownedPlanets.map((p) => p.star_id));
  const ownShips = allShips.filter((s) => s.owner_id === currentPlayerId);
  for (const ship of ownShips) {
    if (ship.location_type === 'star') {
      currentlyVisibleStarIds.add(ship.location_id);
    }
    if (ship.location_type === 'planet') {
      const planet = planetsById.get(ship.location_id);
      if (planet) currentlyVisibleStarIds.add(planet.star_id);
    }
    if (ship.location_type === 'transit') {
      currentlyVisibleStarIds.add(ship.location_id);
    }
  }

  // Persist any newly explored stars
  await ExploredStarsRepo.markExplored(currentPlayerId, [...currentlyVisibleStarIds]);

  // Load full set of historically explored stars (persisted)
  const exploredStarIdList = await ExploredStarsRepo.getByPlayer(currentPlayerId);
  const exploredStarIds = new Set<number>(exploredStarIdList);

  const exploredPlanets = allNonOwnedPlanets.filter((p) => exploredStarIds.has(p.star_id));

  const ownedWithStats: Record<string, PlanetWithStats> = {};
  let researchPerTurn = 0;
  for (const planet of ownedPlanets) {
    researchPerTurn += calculateResearchOutput(planet, currentPlayer, planetSpecials, techBonuses);
    const stats = calculatePlanetStats(planet, currentPlayer, planetSpecials, techBonuses);
    ownedWithStats[planet.id] = { ...planet, stats };
  }

  const exploredWithStats: Record<string, PlanetWithStats> = {};
  for (const planet of exploredPlanets) {
    exploredWithStats[planet.id] = {
      ...planet,
      stats: calculatePlanetStats(planet, currentPlayer, planetSpecials, techBonuses),
    };
  }

  // Denormalize ship designs onto ships (all designs so opponent ships get their design too)
  // Also resolve star_id for planet-located ships so the client can render them
  // without needing full planet visibility.
  const designsById = new Map(allShipDesigns.map((d) => [d.id, d]));
  const shipsWithDesign = allShips.map((ship) => ({
    ...ship,
    design: designsById.get(ship.design_id),
    star_id: ship.location_type === 'planet'
      ? (planetsById.get(ship.location_id)?.star_id ?? null)
      : (ship.location_type === 'star' ? ship.location_id : null),
  }));

  // Compute visibility
  const visibility = computeVisibleShips(
    currentPlayerId,
    shipsWithDesign,
    ownedPlanets,
    allPlanets,
    stars,
    currentPlayer.detection_range,
    currentPlayer.ship_detection_range,
  );

  // Build ship build queues keyed by star_id (combined across all owned planets at each star)
  const ownedStarIds = [...new Set(ownedPlanets.map((p) => p.star_id))];
  const shipBuildQueues: Record<string, import('@mooo/shared').ShipBuildQueueItem[]> = {};
  for (const starId of ownedStarIds) {
    const items = await ShipBuildQueueRepo.getByStar(starId, currentPlayerId);
    if (items.length > 0) {
      shipBuildQueues[String(starId)] = items;
    }
  }

  // ── Build research state ──────────────────────────────────────────────────
  const [currentLevels, researchAllocation, researchProgress, maxAvailableLevels, costMap] = await Promise.all([
    PlayerResearchAllocationRepo.getCurrentTechLevels(currentPlayerId),
    PlayerResearchAllocationRepo.getPlayerAllocation(currentPlayerId),
    PlayerResearchAllocationRepo.getPlayerProgress(currentPlayerId),
    TechRepo.getMaxLevelsByCategory(),
    TechLevelCostsRepo.getAllCosts(),
  ]);

  // Build max levels per category from researched techs
  const maxLevels: PlayerMaxTechLevels = { industry: 1, research: 1, defense: 1, planetology: 1, propulsion: 1 };
  for (const techId of researchedTechIds) {
    const t = allTechsResolved.find((x) => x.id === techId);
    if (t) {
      maxLevels[t.category] = Math.max(maxLevels[t.category], t.level);
    }
  }

  const visibleTechIds = computeVisibleTechIds(allTechsResolved, maxLevels);
  const visibleTechs = allTechsResolved.filter((t) => visibleTechIds.has(t.id));

  // Build category techs grouped by level
  const categoryTechs: Record<TechCategory, CategoryLevelTechs[]> = {
    industry: [],
    research: [],
    defense: [],
    planetology: [],
    propulsion: [],
  };
  for (const cat of TECH_CATEGORIES as TechCategory[]) {
    const catTechs = visibleTechs.filter((t) => t.category === cat);
    const levels = Array.from(new Set(catTechs.map((t) => t.level))).sort((a, b) => a - b);
    categoryTechs[cat] = levels.map((lvl) => {
      const lvlTechs = catTechs.filter((t) => t.level === lvl);
      return {
        level: lvl,
        cost: getCategoryLevelCost(costMap, cat, lvl),
        techs: lvlTechs,
      };
    });
  }

  const researchState: ApiResearchState = {
    points: currentPlayer.research_points,
    researchPerTurn,
    allocation: researchAllocation,
    progress: researchProgress,
    currentLevels,
    maxLevels,
    researchedTechIds,
    visibleTechs,
    categoryTechs: categoryTechs as unknown as Record<string, CategoryLevelTechs[]>,
    completedTechs,
  };

  return {
    message: 'success',
    turn: currentPlayer.turn,
    gameOver: victory.gameOver,
    winner: victory.winner,
    stars,
    planets: {
      owned: ownedWithStats,
      explored: exploredWithStats,
    },
    players: playerData,
    ships: {
      own: visibility.own,
      detected: visibility.detected,
      spotted: visibility.spotted,
    },
    research: researchState,
    battles,
    config: {
      species,
      speciesFtlSpeeds,
      planetSpecials,
      starTypes,
      shipDesigns: playerShipDesigns,
      shipBuildQueues,
      hullSizes,
      shipComponents,
      allShipComponents,
      planetEnvironments,
      planetSizes,
      techBonuses,
      galaxyScale,
      fleets: playerFleets,
    },
  };
}