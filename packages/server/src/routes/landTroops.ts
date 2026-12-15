import type { FastifyInstance } from 'fastify';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { treatyAllowsCombat, designHasTroopPods, computeShipAttack } from '@mooo/shared';
import { breakTreatyWithOpponent } from '../services/treatyEnforcement.js';
import type { ShipComponent } from '@mooo/shared';

export async function landTroopsRoute(app: FastifyInstance) {
  app.post<{
    Body: {
      currentPlayer: number;
      ship_ids: number[];
      dest_planet_id: number;
      ignore_treaty?: boolean;
    };
  }>('/api/land_troops', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, ship_ids, dest_planet_id } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(dest_planet_id) || dest_planet_id <= 0) {
      return reply.status(400).send({ message: 'dest_planet_id is required' });
    }
    if (!Array.isArray(ship_ids) || ship_ids.length === 0) {
      return reply.status(400).send({ message: 'ship_ids is required and must be non-empty' });
    }

    // Validate planet ownership (must be enemy planet)
    const planet = await PlanetsRepo.getById(dest_planet_id);
    if (!planet) {
      return reply.status(400).send({ message: 'Planet not found' });
    }
    if (planet.owner_id === null) {
      return reply.status(400).send({ message: 'Planet is unowned' });
    }
    if (planet.owner_id === currentPlayer) {
      return reply.status(400).send({ message: 'Cannot invade own planet' });
    }

    // Enforce treaty: check for NAG+ pact with planet owner
    {
      const treaty = await TreatiesRepo.getPlayerTreaty(currentPlayer, planet.owner_id);
      if (treaty && !treatyAllowsCombat(treaty.treatyType)) {
        if (!request.body.ignore_treaty) {
          return reply
            .status(403)
            .send({
              message:
                'Cannot invade while a non-aggression pact is active with the planet owner. ' +
                'Authorize the action to break the pact.',
            });
        }
        await breakTreatyWithOpponent(currentPlayer, planet.owner_id);
      }
    }

    // Check if defender has armed combat ships in the star system (planet orbit or star)
    const componentConfigs: ShipComponent[] = await GameConfigRepo.getShipComponents();
    const allShips = await ShipsRepo.getAll();
    const shipsInStarSystem = allShips.filter((s) => {
      if (s.owner_id !== planet.owner_id) return false;
      if (s.location_type === 'transit') return false;
      if (s.location_type === 'planet' && s.location_id !== dest_planet_id) return false;
      if (s.location_type === 'star' && s.location_id !== planet.star_id) return false;
      return s.location_type === 'planet' || s.location_type === 'star';
    });
    const designs = await ShipDesignsRepo.getAll();
    const designsById = new Map(designs.map((d) => [d.id, d]));
    const defenderHasCombat = shipsInStarSystem.some((s) => {
      const d = designsById.get(s.design_id);
      return d != null && computeShipAttack(d.components, componentConfigs) > 0;
    });
    if (defenderHasCombat) {
      return reply
        .status(400)
        .send({ message: 'Cannot invade - enemy combat ships are present at this star system' });
    }

    // Validate ships and move them to orbit the planet
    const movedIds: number[] = [];
    for (const shipId of ship_ids) {
      if (!Number.isInteger(shipId) || shipId <= 0) continue;

      const ship = await ShipsRepo.getById(shipId);
      if (!ship || ship.owner_id !== currentPlayer) continue;
      if (ship.location_type === 'transit') {
        continue; // Cannot move ships in transit
      }

      const design = designsById.get(ship.design_id);
      if (!design || !designHasTroopPods(design)) continue;

      await ShipsRepo.unassignFleet(shipId);

      // Move ship to orbit the destination planet
      await ShipsRepo.update({
        ...ship,
        fleet_id: null,
        location_type: 'planet',
        location_id: dest_planet_id,
      });
      movedIds.push(shipId);
    }

    if (movedIds.length === 0) {
      return reply.status(400).send({ message: 'No valid troop ships could be moved' });
    }

    return reply.send({
      message: `Moved ${movedIds.length} ship(s) to orbit planet ${dest_planet_id}`,
      ship_ids: movedIds,
    });
  });
}
