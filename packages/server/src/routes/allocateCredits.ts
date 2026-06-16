import type { FastifyInstance } from 'fastify';
import type { AllocateCreditsRequest, AllocateCreditsResponse } from '@mooo/shared';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';

export async function allocateCreditsRoute(app: FastifyInstance) {
  app.post<{ Body: AllocateCreditsRequest }>('/api/allocate_credits', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, queue_item_id, credits_amount } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(queue_item_id) || queue_item_id <= 0) {
      return reply.status(400).send({ message: 'queue_item_id is required' });
    }
    if (typeof credits_amount !== 'number' || credits_amount <= 0) {
      return reply.status(400).send({ message: 'credits_amount must be a positive number' });
    }

    // Verify queue item belongs to this player
    const item = await ShipBuildQueueRepo.getById(queue_item_id);
    if (!item) {
      return reply.status(404).send({ message: 'Queue item not found' });
    }
    const planet = await PlanetsRepo.getById(item.planet_id);
    if (!planet || planet.owner_id !== currentPlayer) {
      return reply.status(403).send({ message: 'Queue item not owned by current player' });
    }

    // Credit generators cannot have credits allocated
    if (item.is_credit_generator) {
      return reply.status(400).send({ message: 'Cannot allocate credits to a credit generator' });
    }

    // Check player has enough credits
    const player = await PlayersRepo.getById(currentPlayer);
    if (!player || (player.credits ?? 0) < credits_amount) {
      return reply.status(400).send({ message: 'Insufficient credits' });
    }

    // Deduct credits from player
    await PlayersRepo.updateColumnForOwner(currentPlayer, currentPlayer, 'credits', (player.credits ?? 0) - credits_amount);

    // Allocate credits to queue item (accumulates)
    const newAllocated = (item.credits_allocated ?? 0) + credits_amount;
    await ShipBuildQueueRepo.updateCreditsAllocated(queue_item_id, newAllocated);

    const response: AllocateCreditsResponse = {
      message: 'Credits allocated',
      credits_remaining: (player.credits ?? 0) - credits_amount,
    };
    return reply.send(response);
  });
}
