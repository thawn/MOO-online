import type { FastifyInstance } from 'fastify';
import { executeNextTurn } from '../services/nextTurn.js';
import { buildGameStateResponse } from '../services/gameState.js';
import { checkVictory } from '../services/checkVictory.js';
import { sendValidationError, validateBody, validatePositiveInt } from './helpers.js';

export async function nextTurnRoute(app: FastifyInstance) {
  app.post<{ Body: { currentPlayer: number } }>('/api/next_turn', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);

    const { playerCompletedTechs, battlesWithRowId, treatyBreakEvents } = await executeNextTurn(
      currentPlayer.value
    );
    const victory = await checkVictory();
    const data = await buildGameStateResponse(
      currentPlayer.value,
      playerCompletedTechs,
      battlesWithRowId,
      treatyBreakEvents,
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
