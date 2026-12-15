import type { FastifyInstance } from 'fastify';
import type { ScrapShipRequest, ScrapShipResponse } from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { pool } from '../db/connection.js';
import { computeShipCost } from '@mooo/shared';

/** Credit refund: 20% of production cost when scrapping a ship. */
const SCRAP_REFUND_RATE = 0.2;

export async function scrapShipRoute(app: FastifyInstance) {
  app.post<{ Body: ScrapShipRequest }>('/api/scrap_ship', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, ship_id } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(ship_id) || ship_id <= 0) {
      return reply.status(400).send({ message: 'ship_id is required' });
    }

    const ship = await ShipsRepo.getById(ship_id);
    if (!ship) {
      return reply.status(404).send({ message: `Ship ${ship_id} not found` });
    }
    if (ship.owner_id !== currentPlayer) {
      return reply
        .status(403)
        .send({ message: `Ship ${ship_id} is not owned by player ${currentPlayer}` });
    }

    // Calculate credit refund
    let creditRefund = 0;
    if (ship.design_id) {
      const design = await ShipDesignsRepo.getById(ship.design_id);
      if (design) {
        const [hullConfigs, componentConfigs] = await Promise.all([
          GameConfigRepo.getHullSizes(),
          GameConfigRepo.getShipComponents(),
        ]);
        const cost = computeShipCost(
          design.hull_size,
          design.components,
          hullConfigs,
          componentConfigs
        );
        creditRefund = Math.round(cost * SCRAP_REFUND_RATE * 100) / 100;
      }
    }

    await ShipsRepo.deleteById(ship_id);

    if (creditRefund > 0) {
      await pool.execute('UPDATE players SET credits = credits + ? WHERE id = ?', [
        creditRefund,
        currentPlayer,
      ]);
    }

    const response: ScrapShipResponse = {
      message: `Ship scrapped${creditRefund > 0 ? `, refunded ${creditRefund.toFixed(2)} credits` : ''}`,
      creditRefund,
    };
    return reply.send(response);
  });
}
