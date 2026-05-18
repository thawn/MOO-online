import type { FastifyInstance } from 'fastify';
import { validateShipDesign } from '@mooo/shared';
import type { CreateShipDesignRequest, CreateShipDesignResponse } from '@mooo/shared';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';

export async function createShipDesignRoute(app: FastifyInstance) {
  app.post<{ Body: CreateShipDesignRequest }>('/api/create_ship_design', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, name, hull_size, components } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!name || typeof name !== 'string' || name.trim() === '') {
      return reply.status(400).send({ message: 'Design name is required' });
    }
    if (!hull_size || typeof hull_size !== 'string') {
      return reply.status(400).send({ message: 'hull_size is required' });
    }
    if (!Array.isArray(components)) {
      return reply.status(400).send({ message: 'components must be an array' });
    }

    // Validate design
    const [hullConfigs, componentConfigs] = await Promise.all([
      GameConfigRepo.getHullSizes(),
      GameConfigRepo.getShipComponents(),
    ]);
    const validation = validateShipDesign(hull_size, components, hullConfigs, componentConfigs);
    if (!validation.valid) {
      return reply.status(400).send({ message: `Invalid ship design: ${validation.errors.join(', ')}` });
    }

    const design = await ShipDesignsRepo.create(name.trim(), hull_size, components, currentPlayer);

    const response: CreateShipDesignResponse = {
      message: 'Ship design created',
      design,
    };
    return reply.send(response);
  });
}
