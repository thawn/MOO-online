import type { FastifyInstance } from 'fastify';
import { designHasFTL, startFTLTransit, redirectFTLTransit, moveShipToPlanet, computeReachableStars, isPlayerBlockadedAtStar } from '@mooo/shared';
import type { MoveShipRequest, MoveShipResponse } from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';

export async function moveShipRoute(app: FastifyInstance) {
  app.post<{ Body: MoveShipRequest }>('/api/move_ship', async (request, reply) => {
    if (!request.body || typeof request.body !== 'object') {
      return reply.status(400).send({ message: 'Request body is required' });
    }
    const { currentPlayer, ship_id, dest_star_id, dest_planet_id } = request.body;

    if (!Number.isInteger(currentPlayer) || currentPlayer <= 0) {
      return reply.status(400).send({ message: 'currentPlayer is required' });
    }
    if (!Number.isInteger(ship_id) || ship_id <= 0) {
      return reply.status(400).send({ message: 'ship_id is required' });
    }
    if (dest_star_id == null && dest_planet_id == null) {
      return reply.status(400).send({ message: 'Either dest_star_id or dest_planet_id is required' });
    }

    // Verify ship ownership
    const ship = await ShipsRepo.getById(ship_id);
    if (!ship) {
      return reply.status(404).send({ message: `Ship ${ship_id} not found` });
    }
    if (ship.owner_id !== currentPlayer) {
      return reply.status(403).send({ message: `Ship ${ship_id} does not belong to player ${currentPlayer}` });
    }

    // Get design for FTL check
    const design = await ShipDesignsRepo.getById(ship.design_id);

    // Gather fleet ships if this ship belongs to a fleet (all-or-nothing move)
    const fleetShipIds: number[] = [];
    if (ship.fleet_id != null) {
      const fleetShips = await ShipsRepo.getByFleetId(ship.fleet_id);
      fleetShipIds.push(...fleetShips.map((fs) => fs.id));
    }

    if (dest_star_id != null) {
      // Inter-star FTL move (or redirect)
      if (!design || !designHasFTL(design)) {
        return reply.status(400).send({ message: 'Ship does not have an FTL drive' });
      }
      const allStars = await StarsRepo.getAll();
      const destStar = allStars.find((s) => s.id === dest_star_id);
      if (!destStar) {
        return reply.status(404).send({ message: `Star ${dest_star_id} not found` });
      }
      const player = await PlayersRepo.getById(currentPlayer);
      if (!player) {
        return reply.status(404).send({ message: `Player ${currentPlayer} not found` });
      }
      // Validate destination is within the player's max ship range
      const ownedPlanets = await PlanetsRepo.getByOwner(currentPlayer);
      const ownedStarIds = [...new Set(ownedPlanets.map((p) => p.star_id))];
      const reachableStarIds = computeReachableStars(allStars, ownedStarIds, player.max_ship_range);
      if (!reachableStarIds.has(destStar.id)) {
        return reply.status(400).send({ message: 'Destination star is beyond maximum ship range' });
      }

      // Move lead ship
      let updated;
      if (ship.location_type === 'transit') {
        if (player.can_redirect_ships !== 1) {
          return reply.status(403).send({ message: 'Player cannot redirect ships in transit' });
        }
        updated = redirectFTLTransit(ship, dest_star_id);
      } else if (ship.location_type === 'star') {
        // Check for an opponent blockade preventing FTL departure
        const componentConfigs = await GameConfigRepo.getShipComponents();
        const allShips = await ShipsRepo.getAll();
        const allDesigns = await ShipDesignsRepo.getAll();
        const designsById = new Map(allDesigns.map((d) => [d.id, d]));
        const enrichedShips = allShips.map((s) => ({ ...s, design: designsById.get(s.design_id) }));
        if (isPlayerBlockadedAtStar(enrichedShips, ship.location_id, currentPlayer, componentConfigs)) {
          return reply.status(403).send({
            message: 'Cannot depart — this star system is under enemy blockade',
          });
        }
        updated = startFTLTransit(ship, dest_star_id);
        updated = { ...updated, dispatched_this_turn: 1, is_blockading: false };
      } else {
        return reply.status(400).send({ message: 'Ship must be at a star or in transit to initiate FTL move' });
      }
      await ShipsRepo.update(updated);

      // Move fleet followers (same move order, skip lead ship)
      for (const followId of fleetShipIds) {
        if (followId === ship_id) continue;
        const followShip = await ShipsRepo.getById(followId);
        if (!followShip) continue;

        let followUpdated;
        if (followShip.location_type === 'transit') {
          followUpdated = redirectFTLTransit(followShip, dest_star_id);
        } else if (followShip.location_type === 'star') {
          followUpdated = startFTLTransit(followShip, dest_star_id);
          followUpdated = { ...followUpdated, dispatched_this_turn: 1, is_blockading: false };
        } else if (followShip.location_type === 'planet') {
          // Ship at planet: move to star-level then transit
          followUpdated = startFTLTransit({ ...followShip, location_type: 'star', location_id: 0 }, dest_star_id);
          followUpdated = { ...followUpdated, dispatched_this_turn: 1, is_blockading: false };
        } else {
          continue;
        }
        await ShipsRepo.update(followUpdated);
      }
    } else if (dest_planet_id != null) {
      // Intra-star move to planet
      if (ship.location_type === 'transit') {
        return reply.status(400).send({ message: 'Cannot move ship while in FTL transit' });
      }
      const planet = await PlanetsRepo.getById(dest_planet_id);
      if (!planet) {
        return reply.status(404).send({ message: `Planet ${dest_planet_id} not found` });
      }
      let currentStarId: number | null = null;
      if (ship.location_type === 'star') {
        currentStarId = ship.location_id;
      } else if (ship.location_type === 'planet') {
        const currentPlanet = await PlanetsRepo.getById(ship.location_id);
        if (!currentPlanet) {
          return reply.status(400).send({ message: 'Ship is at an unknown planet location' });
        }
        currentStarId = currentPlanet.star_id;
      }
      if (currentStarId == null || planet.star_id !== currentStarId) {
        return reply.status(400).send({ message: 'Destination planet must be in the same star system as ship' });
      }
      const updated = moveShipToPlanet(ship, dest_planet_id);
      await ShipsRepo.update(updated);

      // Move fleet followers to same planet
      for (const followId of fleetShipIds) {
        if (followId === ship_id) continue;
        const followShip = await ShipsRepo.getById(followId);
        if (!followShip) continue;
        if (followShip.location_type === 'transit') continue;
        const followUpdated = moveShipToPlanet(followShip, dest_planet_id);
        await ShipsRepo.update(followUpdated);
      }
    }

    const response: MoveShipResponse = { message: 'Ship move order accepted' };
    return reply.send(response);
  });
}
