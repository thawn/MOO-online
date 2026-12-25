import type { FastifyInstance } from 'fastify';
import {
  TREATY_TYPES,
  type CounterTreatyOffer,
  type ResolveTreatyOfferRequest,
  type TreatyType,
} from '@mooo/shared';
import { PendingTreatyOffersRepo } from '../db/repositories/PendingTreatyOffersRepo.js';
import {
  acceptPendingTreatyOffer,
  acknowledgeWarOffer,
  counterPendingTreatyOffer,
  declinePendingTreatyOffer,
} from '../services/pendingTreatyOffers.js';
import { executeNextTurn } from '../services/nextTurn.js';
import { buildGameStateResponse } from '../services/gameState.js';
import { checkVictory } from '../services/checkVictory.js';
import {
  loadPlayerBattleRows,
  sendValidationError,
  validateBody,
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

      const actionValue = (body.value as { action?: unknown }).action;
      if (
        typeof actionValue !== 'string' ||
        !['accept', 'decline', 'acknowledge', 'counter'].includes(actionValue)
      ) {
        return reply.status(400).send({ message: 'Invalid treaty offer action' });
      }
      const action = actionValue;

      let decision;
      if (action === 'counter') {
        const rawCounter = (body.value as { counter?: unknown }).counter;
        if (!rawCounter || typeof rawCounter !== 'object') {
          return reply.status(400).send({ message: 'Counter-offer payload is required' });
        }
        const counter = rawCounter as {
          treatyType?: unknown;
          sweeteners?: unknown;
          playerSweeteners?: unknown;
        };
        if (
          typeof counter.treatyType !== 'string' ||
          !TREATY_TYPES.includes(counter.treatyType as TreatyType)
        ) {
          return reply.status(400).send({ message: 'Invalid counter-offer treaty type' });
        }
        const emptySweeteners = { credits: 0, techIds: [], planetIds: [] };
        const sweeteners =
          counter.sweeteners && typeof counter.sweeteners === 'object'
            ? (counter.sweeteners as CounterTreatyOffer['sweeteners'])
            : emptySweeteners;
        const playerSweeteners =
          counter.playerSweeteners && typeof counter.playerSweeteners === 'object'
            ? (counter.playerSweeteners as CounterTreatyOffer['playerSweeteners'])
            : emptySweeteners;
        decision = await counterPendingTreatyOffer(currentPlayer.value, offerId.value, {
          treatyType: counter.treatyType as TreatyType,
          sweeteners,
          playerSweeteners,
        });
      } else if (action === 'accept') {
        decision = await acceptPendingTreatyOffer(currentPlayer.value, offerId.value);
      } else if (action === 'acknowledge') {
        decision = await acknowledgeWarOffer(currentPlayer.value, offerId.value);
      } else {
        decision = await declinePendingTreatyOffer(currentPlayer.value, offerId.value);
      }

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
      return reply.send({
        ...data,
        treatyOfferResolution: decision.data.resolution,
      });
    }
  );
}
