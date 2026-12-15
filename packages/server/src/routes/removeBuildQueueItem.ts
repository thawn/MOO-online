import type { FastifyInstance } from 'fastify';
import type { RemoveBuildQueueItemRequest, RemoveBuildQueueItemResponse } from '@mooo/shared';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';

export async function removeBuildQueueItemRoute(app: FastifyInstance) {
  app.post<{ Body: RemoveBuildQueueItemRequest }>(
    '/api/remove_build_queue_item',
    async (request, reply) => {
      if (!request.body || typeof request.body !== 'object') {
        return reply.status(400).send({ message: 'Request body is required' });
      }
      const { currentPlayer, queue_item_id } = request.body;

      if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
        return reply.status(400).send({ message: 'currentPlayer is required' });
      }
      if (!Number.isInteger(queue_item_id) || queue_item_id <= 0) {
        return reply.status(400).send({ message: 'queue_item_id is required' });
      }

      const item = await ShipBuildQueueRepo.getById(queue_item_id);
      if (!item) {
        return reply.status(404).send({ message: `Queue item ${queue_item_id} not found` });
      }

      // Verify ownership via planet
      const planet = await PlanetsRepo.getById(item.planet_id);
      if (!planet || planet.owner_id !== currentPlayer) {
        return reply.status(403).send({ message: 'Not authorized to modify this build queue' });
      }

      await ShipBuildQueueRepo.deleteById(queue_item_id);

      // Compact positions
      const remaining = await ShipBuildQueueRepo.getByPlanet(item.planet_id);
      if (remaining.length > 0) {
        await ShipBuildQueueRepo.setPositions(remaining.map((r) => r.id));
      }

      const response: RemoveBuildQueueItemResponse = { message: 'Queue item removed' };
      return reply.send(response);
    }
  );
}
