import type { RowDataPacket } from 'mysql2/promise';
import { pool } from '../db/connection.js';
import { resetDb } from '../db/resetDatabase.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { randInt } from './galaxyHelpers.js';

/**
 * Generate a single-star combat arena with `numPlayers` players.
 *
 * Layout:
 * - 1 yellow star at center (0.5, 0.5)
 * - numPlayers homeworld planets (one per player)
 * - 2 neutral contested planets
 * All planets are terran, medium size.
 *
 * Returns the first player's ID.
 */
export async function generateCombatArena(
  numPlayers: number,
  speciesNames?: string[],
): Promise<number> {
  // Reset all tables for complete isolation
  await resetDb(pool as import('../db/sqlitePool.js').SqlitePool);

  // Create single star at center
  const [star] = await StarsRepo.insertMany([
    { type: 'yellow', name: 'Combat Arena', x: 0.5, y: 0.5, deployment_target_star_id: null },
  ]);

  // Create planets: one per player (homeworlds) + 2 neutral contested
  const totalPlanets = numPlayers + 2;
  const planetNames = [
    'Alpha', 'Beta', 'Gamma', 'Delta', 'Epsilon',
    'Zeta', 'Eta', 'Theta', 'Iota', 'Kappa',
  ];
  const planetsToInsert: Parameters<typeof PlanetsRepo.insertMany>[0] = [];

  // Load planet size data for neutral planets (medium = 8, terran population_factor from env)
  const [sizeRows] = await pool.execute<RowDataPacket[]>(
    `SELECT planet_sizes.population FROM planet_sizes WHERE planet_sizes.size = 'medium'`,
  );
  const basePop = sizeRows.length > 0 ? sizeRows[0].population : 8;
  const terranFactor = 1.2;
  const maxPop = basePop * terranFactor;

  for (let i = 0; i < totalPlanets; i++) {
    planetsToInsert.push({
      star_id: star.id,
      name: `${star.name} ${planetNames[i] ?? i}`,
      environment: 'terran',
      size: 'medium',
      special: 'none',
      max_pop: maxPop,
      owner_id: null,
      population: 0,
      industry: 0,
      troops: 0,
    });
  }

  await PlanetsRepo.insertMany(planetsToInsert);
  const allPlanets = await PlanetsRepo.getByStarId(star.id);

  // Create players
  const players = await PlayersRepo.createPlayers(numPlayers, speciesNames);
  if (players.length === 0) {
    throw new Error('No players were created — is the species table empty?');
  }

  // Assign homeworlds: each player gets their planet
  for (let i = 0; i < players.length; i++) {
    const planet = allPlanets[i];
    await PlanetsRepo.updateHomeworld(
      planet.id,
      star.id,
      players[i].id,
      players[i].species,
      players[i].homeworld_name,
    );
  }

  // Mark homeworld stars as explored for each player
  const { ExploredStarsRepo } = await import('../db/repositories/ExploredStarsRepo.js');
  for (const player of players) {
    await ExploredStarsRepo.markExplored(player.id, [star.id]);
  }

  for (const planet of allPlanets) {
    await PlanetsRepo.updateColumn(planet.id, 'defense', 0.5);
  }

  return players[0].id;
}
