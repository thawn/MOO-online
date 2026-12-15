import type { FastifyInstance } from 'fastify';
import { executeNextTurn } from '../services/nextTurn.js';
import { buildGameStateResponse } from './gameStateHelper.js';
/**
 * Handles the /api/next_turn route.
 * Validates input, orchestrates the full turn pipeline, returns updated game state.
 */
export async function nextTurnRoute(app: FastifyInstance) {
  app.post<{ Body: { currentPlayer: number } }>('/api/next_turn', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }

    const { playerCompletedTechs, battlesWithRowId, treatyBreakEvents } =
      await executeNextTurn(currentPlayer);

    const { checkVictory } = await import('../services/checkVictory.js');
    const victory = await checkVictory();
    const data = await buildGameStateResponse(
      currentPlayer,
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
