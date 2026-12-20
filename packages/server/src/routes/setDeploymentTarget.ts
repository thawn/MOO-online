import type { FastifyInstance } from 'fastify';
import type { SetDeploymentTargetRequest, SetDeploymentTargetResponse } from '@mooo/shared';
import { setDeploymentTarget } from '../services/setDeploymentTarget.js';

export async function setDeploymentTargetRoute(app: FastifyInstance) {
  app.post<{ Body: SetDeploymentTargetRequest }>(
    '/api/set_deployment_target',
    async (request, reply) => {
      if (!request.body || typeof request.body !== 'object') {
        return reply.status(400).send({ message: 'Request body is required' });
      }
      const { currentPlayer, star_id, target_star_id, target_owner_ids } = request.body;

      if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
        return reply.status(400).send({ message: 'currentPlayer is required' });
      }
      if (!Number.isInteger(star_id) || star_id <= 0) {
        return reply.status(400).send({ message: 'star_id is required' });
      }

      const result = await setDeploymentTarget(
        currentPlayer,
        star_id,
        target_star_id,
        target_owner_ids
      );
      if (!result.ok) return reply.status(result.status).send({ message: result.message });

      const response: SetDeploymentTargetResponse = { message: 'Deployment target updated' };
      return reply.send(response);
    }
  );
}
