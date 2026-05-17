import type { FastifyInstance } from 'fastify';
import { buildGameStateResponse } from './gameStateHelper.js';

export async function gameDataRoute(app: FastifyInstance) {
  app.post<{
    Body: { currentPlayer: number };
  }>('/api/get_player_game_data', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }

    const data = await buildGameStateResponse(currentPlayer);
    return reply.send(data);
  });
}
