import type { FastifyInstance } from 'fastify';
import type { BuildCreditGeneratorRequest, BuildCreditGeneratorResponse } from '@mooo/shared';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';

export async function buildCreditGeneratorRoute(app: FastifyInstance) {
  app.post<{ Body: BuildCreditGeneratorRequest }>('/api/build_credit_generator', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, star_id } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(star_id) || star_id <= 0) {
      return reply.status(400).send({ message: 'star_id is required' });
    }

    const planetsAtStar = await PlanetsRepo.getByStarId(star_id);
    const ownedPlanet = planetsAtStar.find((p) => p.owner_id === currentPlayer);
    if (!ownedPlanet) {
      return reply.status(403).send({ message: `No owned planet at star ${star_id} for player ${currentPlayer}` });
    }

    // Check if this star already has a credit generator
    if (await ShipBuildQueueRepo.hasCreditGenerator(star_id, currentPlayer)) {
      return reply.status(400).send({ message: 'A credit generator already exists at this star system' });
    }

    const item = await ShipBuildQueueRepo.enqueueCreditGenerator(ownedPlanet.id);
    const response: BuildCreditGeneratorResponse = {
      message: 'Credit generator queued',
      queue_item_id: item.id,
    };
    return reply.send(response);
  });
}
