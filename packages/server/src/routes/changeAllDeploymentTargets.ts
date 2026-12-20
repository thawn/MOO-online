import type { FastifyInstance } from 'fastify';
import type {
  ChangeAllDeploymentTargetsRequest,
  ChangeAllDeploymentTargetsResponse,
} from '@mooo/shared';
import { changeAllDeploymentTargets } from '../services/setDeploymentTarget.js';

export async function changeAllDeploymentTargetsRoute(app: FastifyInstance) {
  app.post<{ Body: ChangeAllDeploymentTargetsRequest }>(
    '/api/change_all_deployment_targets',
    async (request, reply) => {
      if (!request.body || typeof request.body !== 'object') {
        return reply.status(400).send({ message: 'Request body is required' });
      }
      const { currentPlayer, fromStarId, targetStarId, target_owner_ids } = request.body;

      if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
        return reply.status(400).send({ message: 'currentPlayer is required' });
      }
      if (!Number.isInteger(fromStarId) || fromStarId <= 0) {
        return reply.status(400).send({ message: 'fromStarId is required' });
      }
      if (!Number.isInteger(targetStarId) || targetStarId <= 0) {
        return reply.status(400).send({ message: 'targetStarId is required' });
      }

      const result = await changeAllDeploymentTargets(
        currentPlayer,
        fromStarId,
        targetStarId,
        target_owner_ids
      );
      if (!result.ok) return reply.status(result.status).send({ message: result.message });

      const response: ChangeAllDeploymentTargetsResponse = {
        message: 'Deployment targets updated',
      };
      return reply.send(response);
    }
  );
}
