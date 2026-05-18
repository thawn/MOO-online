import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';
import { calculatePlanetStats, computeVisibleShips } from '@mooo/shared';
import type { GameStateResponse, Planet, Player, PlanetWithStats } from '@mooo/shared';

/**
 * Build the full game state response for a given player.
 * Computes planet stats on the fly — never reads/writes a stats column.
 */
export async function buildGameStateResponse(currentPlayerId: number): Promise<GameStateResponse> {
  const [stars, playerData, ownedPlanets, exploredPlanets, planetSpecials, species, allShips, shipDesigns] =
    await Promise.all([
      StarsRepo.getAll(),
      PlayersRepo.getKnownDataFor(currentPlayerId),
      PlanetsRepo.getByOwner(currentPlayerId),
      PlanetsRepo.getNotOwnedBy(currentPlayerId),
      GameConfigRepo.getPlanetSpecialBonuses(),
      GameConfigRepo.listSpeciesNames(),
      ShipsRepo.getAll(),
      ShipDesignsRepo.getForPlayer(currentPlayerId),
    ]);

  // We need the current player's data to compute stats
  const currentPlayer = playerData.player[currentPlayerId];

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

  // Denormalize ship designs onto ships
  const designsById = new Map(shipDesigns.map((d) => [d.id, d]));
  const shipsWithDesign = allShips.map((ship) => ({
    ...ship,
    design: designsById.get(ship.design_id),
  }));

  // Compute visibility
  const visibility = computeVisibleShips(
    currentPlayerId,
    shipsWithDesign,
    ownedPlanets,
    stars,
    currentPlayer.detection_range,
    currentPlayer.ship_detection_range,
  );

  // Build ship build queues keyed by planet_id
  const ownedPlanetIds = ownedPlanets.map((p) => p.id);
  const queueItems = await ShipBuildQueueRepo.getByPlanets(ownedPlanetIds);
  const shipBuildQueues: Record<string, import('@mooo/shared').ShipBuildQueueItem[]> = {};
  for (const item of queueItems) {
    const key = String(item.planet_id);
    if (!shipBuildQueues[key]) shipBuildQueues[key] = [];
    shipBuildQueues[key].push(item);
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
      shipDesigns,
      shipBuildQueues,
    },
  };
}
