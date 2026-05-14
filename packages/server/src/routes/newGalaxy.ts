import type { FastifyInstance } from 'fastify';
import { generateGalaxy } from '../galaxy/generator.js';
import { buildGameStateResponse } from './gameStateHelper.js';

export async function newGalaxyRoute(app: FastifyInstance) {
  app.post<{
    Body: { num_stars?: number; num_players?: number; currentPlayer: number };
  }>('/api/new_galaxy', async (request, reply) => {
    const { num_stars = 50, num_players = 2, currentPlayer } = request.body;

    if (!currentPlayer) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }

    await generateGalaxy(num_stars, num_players);
    const data = await buildGameStateResponse(1); // Player 1 is always created first
    return reply.send(data);
  });
}
