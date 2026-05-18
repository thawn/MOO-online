import type { FastifyInstance } from 'fastify';
import { validateShipDesign, computeShipHP } from '@mooo/shared';
import type { BuildShipRequest, BuildShipResponse } from '@mooo/shared';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';

export async function buildShipRoute(app: FastifyInstance) {
  app.post<{ Body: BuildShipRequest }>('/api/build_ship', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, star_id, design_id } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(star_id) || star_id <= 0) {
      return reply.status(400).send({ message: 'star_id is required' });
    }
    if (!Number.isInteger(design_id) || design_id <= 0) {
      return reply.status(400).send({ message: 'design_id is required' });
    }

    // Find any owned planet at this star to host the queue item
    const planetsAtStar = await PlanetsRepo.getByStarId(star_id);
    const ownedPlanet = planetsAtStar.find((p) => p.owner_id === currentPlayer);
    if (!ownedPlanet) {
      return reply.status(403).send({ message: `No owned planet at star ${star_id} for player ${currentPlayer}` });
    }

    // Verify design exists and is accessible to the player
    const design = await ShipDesignsRepo.getById(design_id);
    if (!design) {
      return reply.status(404).send({ message: `Ship design ${design_id} not found` });
    }
    if (!design.is_predefined && design.owner_id !== currentPlayer) {
      return reply.status(403).send({ message: `Ship design ${design_id} is not available to player ${currentPlayer}` });
    }

    // Validate the design
    const [hullConfigs, componentConfigs] = await Promise.all([
      GameConfigRepo.getHullSizes(),
      GameConfigRepo.getShipComponents(),
    ]);
    const validation = validateShipDesign(design.hull_size, design.components, hullConfigs, componentConfigs);
    if (!validation.valid) {
      return reply.status(400).send({ message: `Invalid ship design: ${validation.errors.join(', ')}` });
    }

    void computeShipHP; // used in nextTurn when ship is built

    // Add to build queue on the owned planet
    const item = await ShipBuildQueueRepo.enqueue(ownedPlanet.id, design_id);

    const response: BuildShipResponse = {
      message: 'Ship queued for production',
      queue_item_id: item.id,
    };
    return reply.send(response);
  });
}
