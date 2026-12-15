import type { FastifyInstance } from 'fastify';
import { buildGameStateResponse } from './gameStateHelper.js';
import { BattleResultsRepo } from '../db/repositories/BattleResultsRepo.js';
import { checkVictory } from '../services/checkVictory.js';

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

    const battleRows = await BattleResultsRepo.getForPlayer(currentPlayer);
    const battles = battleRows.map((row) => ({
      ...JSON.parse(row.json_blob),
      dbRowId: row.id,
    }));
    const victory = await checkVictory();
    const data = await buildGameStateResponse(currentPlayer, [], battles, [], {
      gameOver: victory.gameOver,
      victoryType: victory.victoryType,
      winner:
        victory.winnerId !== null ? { id: victory.winnerId, name: victory.winnerName! } : null,
    });
    return reply.send(data);
  });
}
