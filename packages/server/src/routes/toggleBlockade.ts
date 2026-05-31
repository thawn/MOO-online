import type { FastifyInstance } from 'fastify';
import type { ToggleBlockadeRequest, ToggleBlockadeResponse } from '@mooo/shared';
import { computeShipAttack } from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';

export async function toggleBlockadeRoute(app: FastifyInstance) {
  app.post<{ Body: ToggleBlockadeRequest }>('/api/toggle_blockade', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, star_id, active } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(star_id) || star_id <= 0) {
      return reply.status(400).send({ message: 'star_id is required' });
    }
    if (typeof active !== 'boolean') {
      return reply.status(400).send({ message: 'active (boolean) is required' });
    }

    // When activating: only armed ships qualify — filter at the application layer
    // When deactivating: clear all ships at the star regardless of armament
    if (active) {
      const componentConfigs = await GameConfigRepo.getShipComponents();
      const allShipsAtStar = await ShipsRepo.getAll().then((ships) =>
        ships.filter(
          (s) =>
            s.owner_id === currentPlayer &&
            s.location_type === 'star' &&
            s.location_id === star_id,
        ),
      );

      const armedShipIds = allShipsAtStar
        .filter((s) => {
          // Enrich with design components for attack calculation
          return computeShipAttack(s.design?.components ?? [], componentConfigs) > 0;
        })
        .map((s) => s.id);

      // Ships without designs fetched separately — get designs for each
      const shipsWithDesigns = await Promise.all(
        allShipsAtStar.map(async (s) => {
          if (s.design) return s;
          const { ShipDesignsRepo } = await import('../db/repositories/ShipDesignsRepo.js');
          const design = await ShipDesignsRepo.getById(s.design_id);
          return { ...s, design: design ?? undefined };
        }),
      );

      const armedIds = shipsWithDesigns
        .filter((s) => computeShipAttack(s.design?.components ?? [], componentConfigs) > 0)
        .map((s) => s.id);

      if (armedIds.length === 0) {
        return reply.status(400).send({
          message: 'No armed ships found at this star to impose a blockade',
        });
      }

      // Set is_blockading=1 only for armed ships; unarmed ships at the star are left as-is
      let updated = 0;
      for (const shipId of armedIds) {
        const rows = await ShipsRepo.updateColumn(shipId, 'is_blockading', 1);
        updated += rows;
      }
      // Ensure unarmed ships at star are not blockading
      const unarmedIds = shipsWithDesigns
        .filter((s) => !armedIds.includes(s.id))
        .map((s) => s.id);
      for (const shipId of unarmedIds) {
        await ShipsRepo.updateColumn(shipId, 'is_blockading', 0);
      }

      const response: ToggleBlockadeResponse = {
        message: `Blockade activated at star ${star_id}`,
        ships_updated: updated,
      };
      return reply.send(response);
    } else {
      // Deactivate: clear is_blockading for all player's ships at this star
      const updated = await ShipsRepo.setBlockadingAtStar(star_id, currentPlayer, false);
      const response: ToggleBlockadeResponse = {
        message: `Blockade deactivated at star ${star_id}`,
        ships_updated: updated,
      };
      return reply.send(response);
    }
  });
}
