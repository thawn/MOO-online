import type { FastifyInstance } from 'fastify';
import type { MergeFleetsRequest, MergeFleetsResponse } from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { FleetsRepo } from '../db/repositories/FleetsRepo.js';

export async function mergeFleetsRoute(app: FastifyInstance) {
  app.post<{ Body: MergeFleetsRequest }>('/api/merge_fleets', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, source_fleet_id, target_fleet_id } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(source_fleet_id) || source_fleet_id <= 0) {
      return reply.status(400).send({ message: 'source_fleet_id is required' });
    }
    if (!Number.isInteger(target_fleet_id) || target_fleet_id <= 0) {
      return reply.status(400).send({ message: 'target_fleet_id is required' });
    }
    if (source_fleet_id === target_fleet_id) {
      return reply.status(400).send({ message: 'Cannot merge a fleet into itself' });
    }

    const sourceFleet = await FleetsRepo.getById(source_fleet_id);
    if (!sourceFleet) {
      return reply.status(404).send({ message: 'Source fleet not found' });
    }
    if (sourceFleet.owner_id !== currentPlayer) {
      return reply.status(403).send({ message: 'Only fleet owner can merge it' });
    }

    const targetFleet = await FleetsRepo.getById(target_fleet_id);
    if (!targetFleet) {
      return reply.status(404).send({ message: 'Target fleet not found' });
    }
    if (targetFleet.owner_id !== currentPlayer) {
      return reply.status(403).send({ message: 'Only fleet owner can merge into it' });
    }

    const sourceShips = await ShipsRepo.getByFleetId(source_fleet_id);
    if (sourceShips.length === 0) {
      return reply.status(400).send({ message: 'Source fleet has no ships to merge' });
    }

    const shipIds = sourceShips.map((s) => s.id);
    await ShipsRepo.assignFleet(shipIds, target_fleet_id);
    await FleetsRepo.deleteById(source_fleet_id);

    const response: MergeFleetsResponse = {
      message: 'Fleets merged successfully',
    };
    return reply.send(response);
  });
}
