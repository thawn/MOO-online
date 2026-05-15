import type { FastifyInstance } from 'fastify';
import { generateGalaxy } from '../galaxy/generator.js';
import { buildGameStateResponse } from './gameStateHelper.js';

const MAX_STARS = 200;
const MIN_PLAYERS = 2;
const MAX_PLAYERS = 8;

export async function newGalaxyRoute(app: FastifyInstance) {
  app.post<{
    Body: { num_stars?: number; num_players?: number; currentPlayer: number };
  }>('/api/new_galaxy', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { num_stars = 50, num_players = 2, currentPlayer } = request.body;

    if (!currentPlayer) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }

    const players = Math.max(MIN_PLAYERS, Math.min(MAX_PLAYERS, Math.floor(Number(num_players) || 2)));
    const min_stars = players * 5; // ensure enough stars for players to start with
    const stars = Math.max(min_stars, Math.min(MAX_STARS, Math.floor(Number(num_stars) || 50)));

    const firstPlayerId = await generateGalaxy(stars, players);
    const data = await buildGameStateResponse(firstPlayerId);
    return reply.send(data);
  });
}
