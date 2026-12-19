import type { FastifyInstance } from 'fastify';
import { buildGameStateResponse } from '../services/gameState.js';
import { BattleResultsRepo } from '../db/repositories/BattleResultsRepo.js';
import { checkVictory } from '../services/checkVictory.js';
import { sendValidationError, validateBody, validatePositiveInt } from './helpers.js';

export async function gameDataRoute(app: FastifyInstance) {
  app.post<{
    Body: { currentPlayer: number };
  }>('/api/get_player_game_data', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);

    const battleRows = await BattleResultsRepo.getForPlayer(currentPlayer.value);
    const battles = battleRows.map((row) => ({
      ...JSON.parse(row.json_blob),
      dbRowId: row.id,
    }));
    const victory = await checkVictory();
    const data = await buildGameStateResponse(currentPlayer.value, [], battles, [], {
      gameOver: victory.gameOver,
      victoryType: victory.victoryType,
      winner:
        victory.winnerId !== null ? { id: victory.winnerId, name: victory.winnerName! } : null,
    });
    return reply.send(data);
  });
}
