import type { FastifyInstance } from 'fastify';
import { BattleResultsRepo } from '../db/repositories/BattleResultsRepo.js';

export async function clearBattlesRoute(app: FastifyInstance) {
  app.post<{
    Body: { currentPlayer: number };
  }>('/api/clear_battles', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }

    await BattleResultsRepo.clearForPlayer(currentPlayer);
    return reply.send({ message: 'success' });
  });

  app.post<{
    Body: { battleId: number; currentPlayer: number };
  }>('/api/clear_battle', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { battleId, currentPlayer } = request.body;

    if (!Number.isInteger(battleId) || battleId <= 0) {
      return reply.status(400).send({ message: 'battleId is required' });
    }
    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }

    const deleted = await BattleResultsRepo.deleteByIdForOwner(battleId, currentPlayer);
    if (deleted === 0) {
      return reply.status(404).send({ message: 'Battle not found' });
    }
    return reply.send({ message: 'success' });
  });
}
