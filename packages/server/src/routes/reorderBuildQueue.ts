import type { FastifyInstance } from 'fastify';
import type { ReorderBuildQueueRequest, ReorderBuildQueueResponse } from '@mooo/shared';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';

export async function reorderBuildQueueRoute(app: FastifyInstance) {
  app.post<{ Body: ReorderBuildQueueRequest }>('/api/reorder_build_queue', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, planet_id, ordered_ids } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(planet_id) || planet_id <= 0) {
      return reply.status(400).send({ message: 'planet_id is required' });
    }
    if (!Array.isArray(ordered_ids) || ordered_ids.length === 0) {
      return reply.status(400).send({ message: 'ordered_ids must be a non-empty array' });
    }
    if (!ordered_ids.every((id) => Number.isInteger(id) && id > 0)) {
      return reply.status(400).send({ message: 'ordered_ids must contain positive integers' });
    }

    // Verify planet ownership
    const planet = await PlanetsRepo.getById(planet_id);
    if (!planet || planet.owner_id !== currentPlayer) {
      return reply.status(403).send({ message: 'Not authorized to modify this build queue' });
    }

    // Verify all items belong to this planet
    const currentQueue = await ShipBuildQueueRepo.getByPlanet(planet_id);
    const currentIds = new Set(currentQueue.map((item) => item.id));
    const orderedSet = new Set(ordered_ids);
    if (
      ordered_ids.length !== currentQueue.length ||
      ![...orderedSet].every((id) => currentIds.has(id))
    ) {
      return reply.status(400).send({ message: 'ordered_ids must contain exactly the current queue item IDs' });
    }

    await ShipBuildQueueRepo.setPositions(ordered_ids);

    const response: ReorderBuildQueueResponse = { message: 'Build queue reordered' };
    return reply.send(response);
  });
}
