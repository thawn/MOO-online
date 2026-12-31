import type { FastifyInstance } from 'fastify';
import type {
  OfferTreatyRequest,
  OfferTreatyResponse,
  TreatySweeteners,
  TreatyType,
} from '@mooo/shared';
import { TREATY_TYPES } from '@mooo/shared';
import { offerTreaty } from '../services/offerTreaty.js';

export async function offerTreatyRoute(app: FastifyInstance) {
  app.post<{ Body: OfferTreatyRequest }>('/api/offer_treaty', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }

    const { currentPlayer, opponentId, treatyType, sweeteners } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'Valid currentPlayer is required' });
    }
    if (!Number.isInteger(opponentId) || opponentId <= 0) {
      return reply.status(400).send({ message: 'Valid opponentId is required' });
    }
    if (typeof treatyType !== 'string' || !TREATY_TYPES.includes(treatyType as TreatyType)) {
      return reply.status(400).send({
        message: `Invalid treatyType. Must be one of: ${TREATY_TYPES.join(', ')}`,
      });
    }
    if (sweeteners !== undefined && sweeteners !== null && typeof sweeteners !== 'object') {
      return reply.status(400).send({ message: 'sweeteners must be an object' });
    }

    const result = await offerTreaty(
      currentPlayer,
      opponentId,
      treatyType as TreatyType,
      sweeteners as Partial<TreatySweeteners> | undefined
    );

    if (!result.ok) {
      return reply.status(result.status).send({ message: result.message });
    }

    const {
      accepted,
      treatyType: tt,
      standingDelta,
      counterOffer,
      maxAcceptanceChance,
    } = result.data;
    const treatyLabels: Record<TreatyType, string> = {
      war: 'War',
      ceasefire: 'Ceasefire',
      peace: 'Peace',
      non_aggression: 'Non-aggression Pact',
      mutual_defense: 'Mutual Defense Pact',
      alliance: 'Alliance',
      trade: 'Trade Agreement',
      joint_research: 'Joint Research Agreement',
    };

    const response: OfferTreatyResponse = {
      message: accepted
        ? `${treatyLabels[tt]} treaty established! Standing +${standingDelta}.`
        : `${treatyLabels[tt]} treaty offer declined.`,
      accepted,
      treatyType: tt,
      standingDelta,
      counterOffer,
      maxAcceptanceChance,
    };
    return reply.send(response);
  });
}
