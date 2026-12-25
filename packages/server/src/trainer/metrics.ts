import type { RowDataPacket } from 'mysql2/promise';
import { pool } from '../db/connection.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { loadConfigSnapshot } from '../services/configSnapshot.js';
import { calculatePlanetStats } from '@mooo/shared';
import type { Player, ShipDesign } from '@mooo/shared';
import type { TrainerMetrics } from './types.js';

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export async function collectMetrics(players: Player[]): Promise<Record<string, TrainerMetrics>> {
  const [config, planets, ships, designs] = await Promise.all([
    loadConfigSnapshot(),
    PlanetsRepo.getAll(),
    ShipsRepo.getAll(),
    ShipDesignsRepo.getAll(),
  ]);

  const [queueRows] = await pool.execute<RowDataPacket[]>(
    `SELECT p.owner_id AS owner_id, COUNT(*) AS cnt
       FROM ship_build_queue q
       JOIN planets p ON p.id = q.planet_id
      WHERE p.owner_id IS NOT NULL
      GROUP BY p.owner_id`
  );
  const [techRows] = await pool.execute<RowDataPacket[]>(
    `SELECT player_id, COUNT(*) AS cnt FROM player_techs GROUP BY player_id`
  );
  const [exploredRows] = await pool.execute<RowDataPacket[]>(
    `SELECT player_id, COUNT(*) AS cnt FROM explored_stars GROUP BY player_id`
  );

  const queueByOwner = new Map<number, number>();
  for (const row of queueRows) {
    queueByOwner.set(Number(row.owner_id), Number(row.cnt));
  }
  const techsByPlayer = new Map<number, number>();
  for (const row of techRows) {
    techsByPlayer.set(Number(row.player_id), Number(row.cnt));
  }
  const exploredByPlayer = new Map<number, number>();
  for (const row of exploredRows) {
    exploredByPlayer.set(Number(row.player_id), Number(row.cnt));
  }

  const designById = new Map<number, ShipDesign>(designs.map((d) => [d.id, d]));
  const result: Record<string, TrainerMetrics> = {};

  for (const player of players) {
    const ownedPlanets = planets.filter((p) => p.owner_id === player.id);
    let population = 0;
    let gdp = 0;
    const starIds = new Set<number>();
    for (const planet of ownedPlanets) {
      const stats = calculatePlanetStats(planet, player, config.planetSpecials);
      population += planet.population;
      gdp += stats.current_gdp;
      starIds.add(planet.star_id);
    }

    const ownedShips = ships.filter((s) => s.owner_id === player.id);
    let warships = 0;
    let shipsInTransit = 0;
    for (const ship of ownedShips) {
      if (ship.location_type === 'transit') shipsInTransit++;
      const design = designById.get(ship.design_id);
      if (design?.components.some((c) => c.includes('weapon'))) warships++;
    }

    result[String(player.id)] = {
      turn: player.turn,
      population: round1(population),
      gdp: round1(gdp),
      ownedPlanets: ownedPlanets.length,
      ownedStarSystems: starIds.size,
      totalShips: ownedShips.length,
      warships,
      shipsInTransit,
      buildQueueLength: queueByOwner.get(player.id) ?? 0,
      techsResearched: techsByPlayer.get(player.id) ?? 0,
      researchPoints: round1(player.research_points),
      exploredStars: exploredByPlayer.get(player.id) ?? 0,
    };
  }

  return result;
}
