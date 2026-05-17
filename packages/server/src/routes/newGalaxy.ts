import type { FastifyInstance } from 'fastify';
import { generateGalaxy } from '../galaxy/generator.js';
import { buildGameStateResponse } from './gameStateHelper.js';
import { isValidGalaxyAge } from '../galaxy/galaxyHelpers.js';

const MAX_STARS = 200;
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 8;
const MIN_AVG_PLANETS = 1;
const MAX_AVG_PLANETS = 10;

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
    const min_stars = players * 5; // ensure enough stars for players to start with
    const stars = Math.max(min_stars, Math.min(MAX_STARS, Math.floor(Number(num_stars) || 50)));

    const firstPlayerId = await generateGalaxy(stars, players, species_names, undefined, galaxy_age, avgPlanets);
    const data = await buildGameStateResponse(firstPlayerId);
    return reply.send(data);
  });
}
