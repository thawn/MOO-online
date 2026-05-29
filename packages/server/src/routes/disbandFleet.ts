import type { FastifyInstance } from 'fastify';
import type { DisbandFleetRequest, DisbandFleetResponse } from '@mooo/shared';
import { FleetsRepo } from '../db/repositories/FleetsRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';

export async function disbandFleetRoute(app: FastifyInstance) {
  app.post<{ Body: DisbandFleetRequest }>('/api/disband_fleet', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, fleet_id } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(fleet_id) || fleet_id <= 0) {
      return reply.status(400).send({ message: 'fleet_id is required' });
    }

    const fleet = await FleetsRepo.getById(fleet_id);
    if (!fleet) {
      return reply.status(404).send({ message: 'Fleet not found' });
    }
    if (fleet.owner_id !== currentPlayer) {
      return reply.status(403).send({ message: 'Fleet does not belong to the current player' });
    }

    await ShipsRepo.unassignFleetMany(fleet_id);
    await FleetsRepo.deleteById(fleet_id);

    const response: DisbandFleetResponse = { message: 'Fleet disbanded' };
    return reply.send(response);
  });
}
