import type { FastifyInstance } from 'fastify';
import { buildGameStateResponse } from '../services/gameState.js';
import { checkVictory } from '../services/checkVictory.js';
import {
  loadPlayerBattleRows,
  sendValidationError,
  validateBody,
  validatePositiveInt,
} from './helpers.js';

export async function gameDataRoute(app: FastifyInstance) {
  app.post<{
    Body: { currentPlayer: number };
  }>('/api/get_player_game_data', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);

    const battles = await loadPlayerBattleRows(currentPlayer.value);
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
