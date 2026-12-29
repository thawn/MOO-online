import type { FastifyInstance } from 'fastify';
import type {
  AcceptTreatyCounterOfferRequest,
  TreatyNegotiationContextRequest,
  TreatyType,
} from '@mooo/shared';
import { TREATY_TYPES } from '@mooo/shared';
import { acceptTreatyCounterOffer, getTreatyNegotiationContext } from '../services/offerTreaty.js';
import { sendValidationError, validateBody, validatePositiveInt } from './helpers.js';

export async function treatyNegotiationRoute(app: FastifyInstance) {
  app.post<{ Body: TreatyNegotiationContextRequest }>(
    '/api/treaty_negotiation_context',
    async (request, reply) => {
      const body = validateBody(request.body);
      if (!body.ok) return sendValidationError(reply, body);
      const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
      if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
      const opponentId = validatePositiveInt(body.value.opponentId, 'opponentId');
      if (!opponentId.ok) return sendValidationError(reply, opponentId);

      const result = await getTreatyNegotiationContext(currentPlayer.value, opponentId.value);
      if (!result.ok) return reply.status(result.status).send({ message: result.message });
      return reply.send(result.data);
    }
  );

  app.post<{ Body: AcceptTreatyCounterOfferRequest }>(
    '/api/accept_treaty_counter_offer',
    async (request, reply) => {
      const body = validateBody(request.body);
      if (!body.ok) return sendValidationError(reply, body);
      const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
      if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
      const opponentId = validatePositiveInt(body.value.opponentId, 'opponentId');
      if (!opponentId.ok) return sendValidationError(reply, opponentId);
      const treatyType = body.value.treatyType;
      if (typeof treatyType !== 'string' || !TREATY_TYPES.includes(treatyType as TreatyType)) {
        return reply.status(400).send({ message: 'Invalid treatyType' });
      }
      const rawSweeteners = (body.value as { sweeteners?: unknown }).sweeteners;
      if (
        rawSweeteners !== undefined &&
        rawSweeteners !== null &&
        typeof rawSweeteners !== 'object'
      ) {
        return reply.status(400).send({ message: 'sweeteners must be an object' });
      }

      const result = await acceptTreatyCounterOffer(
        currentPlayer.value,
        opponentId.value,
        treatyType as TreatyType,
        rawSweeteners as AcceptTreatyCounterOfferRequest['sweeteners']
      );
      if (!result.ok) return reply.status(result.status).send({ message: result.message });
      const { accepted, treatyType: tt, standingDelta } = result.data;
      return reply.send({
        message: `${tt} treaty established! Standing +${standingDelta}.`,
        accepted,
        treatyType: tt,
        standingDelta,
      });
    }
  );
}
