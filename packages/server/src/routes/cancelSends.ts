import type { FastifyInstance } from 'fastify';
import type { CancelSendsRequest, CancelSendsResponse } from '@mooo/shared';
import { cancelSends } from '../services/cancelSends.js';
import { sendServiceResult } from './helpers.js';

export async function cancelSendsRoute(app: FastifyInstance) {
  app.post<{ Body: CancelSendsRequest }>('/api/cancel_sends', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, type, fleet_id, ship_ids } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (type !== 'transit' && type !== 'orbit') {
      return reply.status(400).send({ message: 'type must be "transit" or "orbit"' });
    }

    if (type === 'transit') {
      if (!Number.isInteger(fleet_id ?? 0) || (fleet_id ?? 0) <= 0) {
        return reply.status(400).send({ message: 'fleet_id is required for transit type' });
      }
    } else if (!Array.isArray(ship_ids) || ship_ids.length === 0) {
      return reply.status(400).send({ message: 'ship_ids is required for orbit type' });
    }

    const result = await cancelSends(currentPlayer, type, fleet_id, ship_ids);
    return sendServiceResult(reply, result, ({ cancelledCount }): CancelSendsResponse => {
      const location = type === 'transit' ? 'in this fleet' : 'from orbit';
      return {
        message:
          cancelledCount > 0
            ? `Cancelled ${cancelledCount} ship${cancelledCount > 1 ? 's' : ''} ${
                type === 'transit' ? 'from transit' : 'from orbit'
              }`
            : `No ships to cancel ${location}`,
        cancelled_count: cancelledCount,
      };
    });
  });
}
