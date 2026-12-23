import type { FastifyInstance } from 'fastify';
import type { ResolveTreatyOfferRequest } from '@mooo/shared';
import { PendingTreatyOffersRepo } from '../db/repositories/PendingTreatyOffersRepo.js';
import {
  acceptPendingTreatyOffer,
  declinePendingTreatyOffer,
} from '../services/pendingTreatyOffers.js';
import { executeNextTurn } from '../services/nextTurn.js';
import { buildGameStateResponse } from '../services/gameState.js';
import { checkVictory } from '../services/checkVictory.js';
import {
  loadPlayerBattleRows,
  sendValidationError,
  validateBody,
  validateBoolean,
  validatePositiveInt,
} from './helpers.js';

export async function resolveTreatyOfferRoute(app: FastifyInstance) {
  app.post<{ Body: ResolveTreatyOfferRequest }>(
    '/api/resolve_treaty_offer',
    async (request, reply) => {
      const body = validateBody(request.body);
      if (!body.ok) return sendValidationError(reply, body);
      const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
      if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
      const offerId = validatePositiveInt(body.value.offerId, 'offerId');
      if (!offerId.ok) return sendValidationError(reply, offerId);
      const accept = validateBoolean(body.value.accept, 'accept');
      if (!accept.ok) return sendValidationError(reply, accept);

      const decision = accept.value
        ? await acceptPendingTreatyOffer(currentPlayer.value, offerId.value)
        : await declinePendingTreatyOffer(currentPlayer.value, offerId.value);
      if (!decision.ok) {
        return reply.status(decision.status).send({ message: decision.message });
      }

      const remaining = await PendingTreatyOffersRepo.getPendingForRecipient(currentPlayer.value);
      let result;
      if (remaining.length > 0) {
        result = {
          paused: true,
          playerCompletedTechs: [],
          battlesWithRowId: [],
          treatyBreakEvents: [],
        };
      } else {
        result = await executeNextTurn(currentPlayer.value);
      }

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
    }
  );
}
