import type { FastifyInstance } from 'fastify';
import type { FleetRenameRequest, FleetRenameResponse } from '@mooo/shared';
import { FleetsRepo } from '../db/repositories/FleetsRepo.js';

export async function fleetRenameRoute(app: FastifyInstance) {
  app.post<{ Body: FleetRenameRequest }>('/api/fleet_rename', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, fleet_id, name } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(fleet_id) || fleet_id <= 0) {
      return reply.status(400).send({ message: 'fleet_id is required' });
    }
    if (typeof name !== 'string' || !name.trim()) {
      return reply.status(400).send({ message: 'name is required' });
    }

    const fleet = await FleetsRepo.getById(fleet_id);
    if (!fleet) {
      return reply.status(404).send({ message: 'Fleet not found' });
    }
    if (fleet.owner_id !== currentPlayer) {
      return reply.status(403).send({ message: 'Fleet does not belong to the current player' });
    }

    await FleetsRepo.update({ ...fleet, name: name.trim() });

    const response: FleetRenameResponse = { message: 'Fleet renamed' };
    return reply.send(response);
  });
}
