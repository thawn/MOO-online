import type { FastifyInstance } from 'fastify';
import { generateGalaxy } from '../galaxy/generator.js';
import { buildGameStateResponse } from './gameStateHelper.js';
import { PlayerResearchAllocationRepo } from '../db/repositories/PlayerResearchAllocationRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { ExploredStarsRepo } from '../db/repositories/ExploredStarsRepo.js';
import { isValidGalaxyAge } from '../galaxy/galaxyHelpers.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { computeShipHP } from '@mooo/shared';
import { MAX_STARS, MIN_PLAYERS, MAX_PLAYERS, MIN_AVG_PLANETS, MAX_AVG_PLANETS, MIN_STARS_PER_PLAYER } from '@mooo/shared';

// Galaxy generation config derived from game_config table — imported from shared config

export async function newGalaxyRoute(app: FastifyInstance) {
  app.post<{
    Body: {
      num_stars?: number;
      num_players?: number;
      currentPlayer: number;
      species_names?: string[];
      galaxy_age?: string;
      avg_planets_per_star?: number;
    };
  }>('/api/new_galaxy', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const {
      num_stars = 50,
      num_players = 2,
      currentPlayer,
      species_names,
      galaxy_age = 'average',
      avg_planets_per_star = 5,
    } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }

    if (!isValidGalaxyAge(galaxy_age)) {
      return reply.status(400).send({ message: `galaxy_age must be one of: young, average, old` });
    }

    const avgPlanets = Math.max(
      MIN_AVG_PLANETS,
      Math.min(MAX_AVG_PLANETS, Number(avg_planets_per_star) || 5),
    );

    const players = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.floor(Number(num_players) || 2)));
    if (species_names && (!Array.isArray(species_names) || species_names.length !== players)) {
      return reply.status(400).send({ message: `species_names must contain exactly ${players} entries` });
    }
    if (species_names && species_names.some((s) => typeof s !== 'string' || s.trim() === '')) {
      return reply.status(400).send({ message: 'species_names entries must be non-empty strings' });
    }
    const min_stars = players * MIN_STARS_PER_PLAYER; // ensure enough stars for players to start with
    const stars = Math.max(min_stars, Math.min(MAX_STARS, Math.floor(Number(num_stars) || 50)));

    const firstPlayerId = await generateGalaxy(stars, players, species_names, undefined, galaxy_age, avgPlanets);

    // Initialize research allocation for all players (clean old research state first)
    await PlayerResearchAllocationRepo.deleteAll();
    await PlayerTechsRepo.deleteAll();
    await ExploredStarsRepo.deleteAll();
    // Also reset auto-increment for ships/build queue since generateGalaxy spawns ships
    const { resetAutoIncrement } = await import('../db/connection.js');
    await resetAutoIncrement('ships');
    await resetAutoIncrement('ship_build_queue');
    const allPlayers = await PlayersRepo.getAll();
    for (const pid of allPlayers) {
      await PlayerResearchAllocationRepo.ensureExists(pid.id);
    }

    // Spawn 2 Scouts + 1 Colony Ship per player at their homeworld star
    const designs = await ShipDesignsRepo.getPredefined();
    const [hullConfigs, componentConfigs] = await Promise.all([
      GameConfigRepo.getHullSizes(),
      GameConfigRepo.getShipComponents(),
    ]);
    const scoutDesign = designs.find(d => d.name === 'Scout');
    const colonyShipDesign = designs.find(d => d.name === 'Colony Ship');
    for (const player of allPlayers) {
      const homePlanets = await PlanetsRepo.getByOwner(player.id);
      if (homePlanets.length === 0) continue;
      const starId = homePlanets[0].star_id;
      if (scoutDesign) {
        const maxHp = computeShipHP(scoutDesign.hull_size, scoutDesign.components, hullConfigs, componentConfigs);
        for (let i = 0; i < 2; i++) {
          await ShipsRepo.insert({
            name: 'Scout',
            owner_id: player.id,
            design_id: scoutDesign.id,
            location_type: 'star',
            location_id: starId,
            dest_star_id: null,
            transit_progress: 0,
            hp: maxHp,
            max_hp: maxHp,
            is_retreating: false,
          });
        }
      }
      if (colonyShipDesign) {
        const maxHp = computeShipHP(colonyShipDesign.hull_size, colonyShipDesign.components, hullConfigs, componentConfigs);
        await ShipsRepo.insert({
          name: 'Colony Ship',
          owner_id: player.id,
          design_id: colonyShipDesign.id,
          location_type: 'star',
          location_id: starId,
          dest_star_id: null,
          transit_progress: 0,
          hp: maxHp,
          max_hp: maxHp,
          is_retreating: false,
        });
      }
    }

    const data = await buildGameStateResponse(firstPlayerId);
    return reply.send(data);
  });
}
