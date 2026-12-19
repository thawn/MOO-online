import type { FastifyInstance } from 'fastify';
import type { BuildTradeGoodsRequest, BuildTradeGoodsResponse } from '@mooo/shared';
import { buildTradeGoods } from '../services/buildTradeGoods.js';
import {
  sendServiceResult,
  sendValidationError,
  validateBody,
  validatePositiveInt,
} from './helpers.js';

export async function buildTradeGoodsRoute(app: FastifyInstance) {
  app.post<{ Body: BuildTradeGoodsRequest }>('/api/build_trade_goods', async (request, reply) => {
    const body = validateBody(request.body);
    if (!body.ok) return sendValidationError(reply, body);
    const currentPlayer = validatePositiveInt(body.value.currentPlayer, 'currentPlayer');
    if (!currentPlayer.ok) return sendValidationError(reply, currentPlayer);
    const starId = validatePositiveInt(body.value.star_id, 'star_id');
    if (!starId.ok) return sendValidationError(reply, starId);

    const result = await buildTradeGoods(currentPlayer.value, starId.value);
    return sendServiceResult<{ queue_item_id: number }>(
      reply,
      result,
      (data): BuildTradeGoodsResponse => ({
        message: 'Trade goods queued',
        queue_item_id: data.queue_item_id,
      })
    );
  });
}
