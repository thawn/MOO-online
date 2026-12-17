import type { FastifyInstance } from 'fastify';
import type { OfferTreatyRequest, OfferTreatyResponse, TreatyType } from '@mooo/shared';
import { offerTreaty } from '../services/offerTreaty.js';

const VALID_TREATY_TYPES: readonly TreatyType[] = [
  'war',
  'ceasefire',
  'peace',
  'non_aggression',
  'mutual_defense',
  'alliance',
  'trade',
];

export async function offerTreatyRoute(app: FastifyInstance) {
  app.post<{ Body: OfferTreatyRequest }>('/api/offer_treaty', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }

    const { currentPlayer, opponentId, treatyType } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'Valid currentPlayer is required' });
    }
    if (!Number.isInteger(opponentId) || opponentId <= 0) {
      return reply.status(400).send({ message: 'Valid opponentId is required' });
    }
    if (typeof treatyType !== 'string' || !VALID_TREATY_TYPES.includes(treatyType as TreatyType)) {
      return reply.status(400).send({
        message: `Invalid treatyType. Must be one of: ${VALID_TREATY_TYPES.join(', ')}`,
      });
    }

    const result = await offerTreaty(currentPlayer, opponentId, treatyType as TreatyType);

    if (!result.ok) {
      return reply.status(result.status).send({ message: result.message });
    }

    const { accepted, treatyType: tt, standingDelta } = result.data;
    const treatyLabels: Record<TreatyType, string> = {
      war: 'War',
      ceasefire: 'Ceasefire',
      peace: 'Peace',
      non_aggression: 'Non-aggression Pact',
      mutual_defense: 'Mutual Defense Pact',
      alliance: 'Alliance',
      trade: 'Trade Agreement',
    };

    const response: OfferTreatyResponse = {
      message: accepted
        ? `${treatyLabels[tt]} treaty established! Standing +${standingDelta}.`
        : `${treatyLabels[tt]} treaty offer declined.`,
      accepted,
      treatyType: tt,
      standingDelta,
    };
    return reply.send(response);
  });
}
