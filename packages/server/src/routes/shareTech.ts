import type { FastifyInstance } from 'fastify';
import type { ShareTechRequest, ShareTechResponse } from '@mooo/shared';
import { shareTech } from '../services/shareTech.js';

export async function shareTechRoute(app: FastifyInstance) {
  app.post<{ Body: ShareTechRequest }>('/api/share_tech', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, opponentId, techId } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(opponentId) || opponentId <= 0) {
      return reply.status(400).send({ message: 'opponentId is required' });
    }
    if (!Number.isInteger(techId) || techId <= 0) {
      return reply.status(400).send({ message: 'techId is required' });
    }

    const result = await shareTech(currentPlayer, opponentId, techId);

    if (!result.ok) {
      return reply.status(result.status).send({ message: result.message });
    }

    const response: ShareTechResponse = {
      message: `Technology "${result.data.techName}" shared with player ${opponentId}`,
      techName: result.data.techName,
      standingDelta: result.data.standingDelta,
    };
    return reply.send(response);
  });
}
