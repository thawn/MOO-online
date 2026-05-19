import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';
import { ExploredStarsRepo } from '../db/repositories/ExploredStarsRepo.js';
import { calculatePlanetStats, computeVisibleShips } from '@mooo/shared';
import type { GameStateResponse, PlanetWithStats } from '@mooo/shared';

/**
 * Build the full game state response for a given player.
 * Computes planet stats on the fly — never reads/writes a stats column.
 */
export async function buildGameStateResponse(currentPlayerId: number): Promise<GameStateResponse> {
  const [stars, playerData, ownedPlanets, exploredPlanets, planetSpecials, species] = await Promise.all([
    StarsRepo.getAll(),
    PlayersRepo.getKnownDataFor(currentPlayerId),
    PlanetsRepo.getByOwner(currentPlayerId),
    PlanetsRepo.getNotOwnedBy(currentPlayerId),
    GameConfigRepo.getPlanetSpecialBonuses(),
    GameConfigRepo.listSpeciesNames(),
  ]);

  // We need the current player's data to compute stats
  const currentPlayer = playerData.player[currentPlayerId];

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
  for (const planet of ownedPlanets) {
    ownedWithStats[planet.id] = {
      ...planet,
      stats: calculatePlanetStats(planet, currentPlayer, planetSpecials),
    };
  }

  const exploredWithStats: Record<string, PlanetWithStats> = {};
  for (const planet of exploredPlanets) {
    exploredWithStats[planet.id] = {
      ...planet,
      stats: calculatePlanetStats(planet, currentPlayer, planetSpecials),
    };
  }

  // Extract only the display-relevant bonus fields for the client
  const starTypes: GameStateResponse['config']['starTypes'] = {};
  for (const [type, data] of Object.entries(starTypeRows)) {
    starTypes[type] = {
      industry_bonus: data.industry_bonus,
      pop_growth_bonus: data.pop_growth_bonus,
      research_bonus: data.research_bonus,
      description: data.description,
    };
  }

  return {
    message: 'success',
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
    config: {
      species,
      planetSpecials,
    },
  };
}
