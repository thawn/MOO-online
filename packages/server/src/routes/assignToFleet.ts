import type { FastifyInstance } from 'fastify';
import type { AssignToFleetRequest, AssignToFleetResponse } from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { FleetsRepo } from '../db/repositories/FleetsRepo.js';

export async function assignToFleetRoute(app: FastifyInstance) {
  app.post<{ Body: AssignToFleetRequest }>('/api/assign_to_fleet', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, ship_ids, fleet_id } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(fleet_id) || fleet_id <= 0) {
      return reply.status(400).send({ message: 'fleet_id is required' });
    }
    if (!Array.isArray(ship_ids) || ship_ids.length === 0) {
      return reply.status(400).send({ message: 'At least one ship_id is required' });
    }

    const fleet = await FleetsRepo.getById(fleet_id);
    if (!fleet) {
      return reply.status(404).send({ message: 'Fleet not found' });
    }
    if (fleet.owner_id !== currentPlayer) {
      return reply.status(403).send({ message: 'Only fleet owner can modify it' });
    }

    const ships = await Promise.all(ship_ids.map((id) => ShipsRepo.getById(id)));
    if (ships.some((s) => !s)) {
      return reply.status(404).send({ message: 'One or more ships not found' });
    }

    const ownedShips = ships.filter((s) => s?.owner_id === currentPlayer);
    if (ownedShips.length !== ships.length) {
      return reply.status(403).send({ message: 'All ships must belong to the current player' });
    }

    await ShipsRepo.assignFleet(ship_ids, fleet_id);

    const response: AssignToFleetResponse = {
      message: 'Ships assigned to fleet',
      fleet_id,
    };
    return reply.send(response);
  });
}
