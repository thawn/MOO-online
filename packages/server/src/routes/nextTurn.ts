import type { FastifyInstance } from 'fastify';
import { executeNextTurn } from '../services/nextTurn.js';
import { buildGameStateResponse } from '../services/gameState.js';
import { checkVictory } from '../services/checkVictory.js';
import {
  loadPlayerBattleRows,
  sendValidationError,
  validateBody,
  validatePositiveInt,
} from './helpers.js';

export async function nextTurnRoute(app: FastifyInstance) {
  app.post<{ Body: { currentPlayer: number } }>('/api/next_turn', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);

    const result = await executeNextTurn(currentPlayer.value);
    const victory = await checkVictory();
    const battles = result.paused
      ? await loadPlayerBattleRows(currentPlayer.value)
      : result.battlesWithRowId;
    const data = await buildGameStateResponse(
      currentPlayer.value,
      result.playerCompletedTechs,
      battles,
      result.treatyBreakEvents,
      {
        gameOver: victory.gameOver,
        victoryType: victory.victoryType,
        winner:
          victory.winnerId !== null ? { id: victory.winnerId, name: victory.winnerName! } : null,
      }
    );
    return reply.send(data);
  });
}
