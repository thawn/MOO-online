import type { FastifyInstance } from 'fastify';
import type { BuildTradeGoodsRequest, BuildTradeGoodsResponse } from '@mooo/shared';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';

export async function buildTradeGoodsRoute(app: FastifyInstance) {
  app.post<{ Body: BuildTradeGoodsRequest }>('/api/build_trade_goods', async (request, reply) => {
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
      return reply
        .status(403)
        .send({ message: `No owned planet at star ${star_id} for player ${currentPlayer}` });
    }

    // Check if this star already has trade goods
    if (await ShipBuildQueueRepo.hasTradeGoods(star_id, currentPlayer)) {
      return reply.status(400).send({ message: 'Trade goods already exist at this star system' });
    }

    const item = await ShipBuildQueueRepo.enqueueTradeGoods(ownedPlanet.id);
    const response: BuildTradeGoodsResponse = {
      message: 'Trade goods queued',
      queue_item_id: item.id,
    };
    return reply.send(response);
  });
}
