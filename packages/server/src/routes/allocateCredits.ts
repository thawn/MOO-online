import type { FastifyInstance } from 'fastify';
import type { AllocateCreditsRequest, AllocateCreditsResponse } from '@mooo/shared';
import { computeShipCost } from '@mooo/shared';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { SHIP_UPKEEP_CONFIG } from '@mooo/shared';

export async function allocateCreditsRoute(app: FastifyInstance) {
  app.post<{ Body: AllocateCreditsRequest }>('/api/allocate_credits', async (request, reply) => {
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

    // Verify queue item belongs to this player
    const item = await ShipBuildQueueRepo.getById(queue_item_id);
    if (!item) {
      return reply.status(404).send({ message: 'Queue item not found' });
    }
    const planet = await PlanetsRepo.getById(item.planet_id);
    if (!planet || planet.owner_id !== currentPlayer) {
      return reply.status(403).send({ message: 'Queue item not owned by current player' });
    }

    // trade goodss cannot be bought
    if (item.is_trade_goods) {
      return reply.status(400).send({ message: 'Cannot buy a trade goods' });
    }

    // Compute total cost from the ship design
    const design = await ShipDesignsRepo.getById(item.design_id);
    if (!design) {
      return reply.status(404).send({ message: 'Ship design not found' });
    }
    const [hullConfigs, componentConfigs] = await Promise.all([
      GameConfigRepo.getHullSizes(),
      GameConfigRepo.getShipComponents(),
    ]);
    const totalCost = computeShipCost(
      design.hull_size,
      design.components,
      hullConfigs,
      componentConfigs
    );

    // This item is already complete — nothing to buy
    const creditsAlreadyAllocated = item.credits_allocated ?? 0;
    const ppFromCredits = creditsAlreadyAllocated * SHIP_UPKEEP_CONFIG.CREDIT_TO_PP_RATIO;
    const remainingPP = Math.max(0, totalCost - item.production_points_invested - ppFromCredits);
    if (remainingPP <= 0) {
      return reply.status(400).send({ message: 'Ship build is already complete or bought' });
    }

    // Credits needed: ceil(remainingPP / creditToPpRatio)
    const creditsNeeded = Math.ceil(remainingPP / SHIP_UPKEEP_CONFIG.CREDIT_TO_PP_RATIO);

    // Check player has enough credits
    const player = await PlayersRepo.getById(currentPlayer);
    if (!player || (player.credits ?? 0) < creditsNeeded) {
      return reply.status(400).send({
        message: `Insufficient credits: need ${creditsNeeded}, have ${(player?.credits ?? 0).toFixed(1)}`,
      });
    }

    // Deduct credits from player
    await PlayersRepo.updateColumnForOwner(
      currentPlayer,
      currentPlayer,
      'credits',
      (player.credits ?? 0) - creditsNeeded
    );

    // Set credits_allocated — next_turn will convert to PP and complete the ship
    await ShipBuildQueueRepo.updateCreditsAllocated(queue_item_id, creditsNeeded);

    const response: AllocateCreditsResponse = {
      message: `Ship bought for ${creditsNeeded} credits`,
      credits_remaining: (player.credits ?? 0) - creditsNeeded,
    };
    return reply.send(response);
  });
}
