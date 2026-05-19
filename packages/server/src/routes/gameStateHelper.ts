import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { calculatePlanetStats } from '@mooo/shared';
import type { GameStateResponse, Planet, Player, PlanetWithStats } from '@mooo/shared';

/**
 * Build the full game state response for a given player.
 * Computes planet stats on the fly — never reads/writes a stats column.
 */
export async function buildGameStateResponse(currentPlayerId: number): Promise<GameStateResponse> {
  const [stars, playerData, ownedPlanets, exploredPlanets, planetSpecials, species, starTypeRows] = await Promise.all([
    StarsRepo.getAll(),
    PlayersRepo.getKnownDataFor(currentPlayerId),
    PlanetsRepo.getByOwner(currentPlayerId),
    PlanetsRepo.getNotOwnedBy(currentPlayerId),
    GameConfigRepo.getPlanetSpecialBonuses(),
    GameConfigRepo.listSpeciesNames(),
    GameConfigRepo.getStarTypes(),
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
    config: {
      species,
      planetSpecials,
      starTypes,
    },
  };
}
