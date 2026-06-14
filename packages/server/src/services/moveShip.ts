import {
  designHasFTL,
  startFTLTransit,
  redirectFTLTransit,
  moveShipToPlanet,
  computeReachableStars,
  isPlayerBlockadedAtStar,
  getBlockadingPlayerIds,
} from '@mooo/shared';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { ok, fail } from './types.js';
import type { ServiceResult } from './types.js';

export async function moveShip(
  playerId: number,
  shipId: number,
  destStarId?: number | null,
  destPlanetId?: number | null,
): Promise<ServiceResult> {
  if (destStarId == null && destPlanetId == null)
    return fail(400, 'Either dest_star_id or dest_planet_id is required');

  const ship = await ShipsRepo.getById(shipId);
  if (!ship) return fail(404, `Ship ${shipId} not found`);
  if (ship.owner_id !== playerId) return fail(403, `Ship ${shipId} does not belong to player ${playerId}`);

  const design = await ShipDesignsRepo.getById(ship.design_id);

  // Gather fleet ships for all-or-nothing moves
  const fleetShipIds: number[] = [];
  if (ship.fleet_id != null) {
    const fleetShips = await ShipsRepo.getByFleetId(ship.fleet_id);
    fleetShipIds.push(...fleetShips.map((fs) => fs.id));
  }

  if (destStarId != null) {
    if (!design || !designHasFTL(design)) return fail(400, 'Ship does not have an FTL drive');

    const allStars = await StarsRepo.getAll();
    const destStar = allStars.find((s) => s.id === destStarId);
    if (!destStar) return fail(404, `Star ${destStarId} not found`);

    const player = await PlayersRepo.getById(playerId);
    if (!player) return fail(404, `Player ${playerId} not found`);

    const ownedPlanets = await PlanetsRepo.getByOwner(playerId);
    const ownedStarIds = [...new Set(ownedPlanets.map((p) => p.star_id))];

    // Determine which owned stars are enemy-blockaded (cannot serve as range bases)
    const componentConfigs = await GameConfigRepo.getShipComponents();
    const allShips = await ShipsRepo.getAll();
    const allDesigns = await ShipDesignsRepo.getAll();
    const designsById = new Map(allDesigns.map((d) => [d.id, d]));
    const enrichedShips = allShips.map((s) => ({ ...s, design: designsById.get(s.design_id) }));
    const excludedStarIds = new Set<number>();
    for (const starId of ownedStarIds) {
      const blockaders = getBlockadingPlayerIds(enrichedShips, starId, componentConfigs);
      blockaders.delete(playerId);
      if (blockaders.size > 0) {
        excludedStarIds.add(starId);
      }
    }
    const reachableStarIds = computeReachableStars(allStars, ownedStarIds, player.max_ship_range, excludedStarIds);

    // Stranded check: ship at a unreachable star cannot depart (in-transit ships are not stranded)
    if (ship.location_type === 'star' && !reachableStarIds.has(ship.location_id))
      return fail(403, 'Ship is stranded — this system is not reachable from your territory');

    if (!reachableStarIds.has(destStar.id)) return fail(400, 'Destination star is beyond maximum ship range');

    let updated;
    if (ship.location_type === 'transit') {
      if (player.can_redirect_ships !== 1) return fail(403, 'Player cannot redirect ships in transit');
      const originStar = allStars.find((s) => s.id === ship.location_id);
      if (!originStar) return fail(400, 'Ship origin star not found');
      updated = redirectFTLTransit(ship, originStar, destStar, destStarId);
    } else if (ship.location_type === 'star') {
      if (isPlayerBlockadedAtStar(enrichedShips, ship.location_id, playerId, componentConfigs))
        return fail(403, 'Cannot depart — this star system is under enemy blockade');
      const originStar = allStars.find((s) => s.id === ship.location_id);
      if (!originStar) return fail(400, 'Ship origin star not found');
      updated = startFTLTransit(ship, destStarId, originStar);
      updated = { ...updated, dispatched_this_turn: 1, is_blockading: false };
    } else {
      return fail(400, 'Ship must be at a star or in transit to initiate FTL move');
    }
    await ShipsRepo.update(updated);

    // Move fleet followers
    for (const followId of fleetShipIds) {
      if (followId === shipId) continue;
      const followShip = await ShipsRepo.getById(followId);
      if (!followShip) continue;

      let followUpdated;
      if (followShip.location_type === 'transit') {
        const followOriginStar = allStars.find((s) => s.id === followShip.location_id);
        if (!followOriginStar) continue;
        followUpdated = redirectFTLTransit(followShip, followOriginStar, destStar, destStarId);
      } else if (followShip.location_type === 'star') {
        const followOriginStar = allStars.find((s) => s.id === followShip.location_id);
        if (!followOriginStar) continue;
        followUpdated = startFTLTransit(followShip, destStarId, followOriginStar);
        followUpdated = { ...followUpdated, dispatched_this_turn: 1, is_blockading: false };
      } else if (followShip.location_type === 'planet') {
        // planet-located fleet member: look up actual parent star for departure
        const planet = await PlanetsRepo.getById(followShip.location_id);
        if (!planet) continue;
        const parentStar = allStars.find((s) => s.id === planet.star_id);
        if (!parentStar) continue;
        followUpdated = startFTLTransit(
          { ...followShip, location_type: 'star', location_id: planet.star_id },
          destStarId,
          parentStar,
        );
        followUpdated = { ...followUpdated, dispatched_this_turn: 1, is_blockading: false };
      } else {
        continue;
      }
      await ShipsRepo.update(followUpdated);
    }
  } else if (destPlanetId != null) {
    if (ship.location_type === 'transit') return fail(400, 'Cannot move ship while in FTL transit');

    const planet = await PlanetsRepo.getById(destPlanetId);
    if (!planet) return fail(404, `Planet ${destPlanetId} not found`);

    let currentStarId: number | null = null;
    if (ship.location_type === 'star') {
      currentStarId = ship.location_id;
    } else if (ship.location_type === 'planet') {
      const currentPlanet = await PlanetsRepo.getById(ship.location_id);
      if (!currentPlanet) return fail(400, 'Ship is at an unknown planet location');
      currentStarId = currentPlanet.star_id;
    }
    if (currentStarId == null || planet.star_id !== currentStarId)
      return fail(400, 'Destination planet must be in the same star system as ship');

    const updated = moveShipToPlanet(ship, destPlanetId);
    await ShipsRepo.update(updated);

    // Move fleet followers
    for (const followId of fleetShipIds) {
      if (followId === shipId) continue;
      const followShip = await ShipsRepo.getById(followId);
      if (!followShip) continue;
      if (followShip.location_type === 'transit') continue;
      await ShipsRepo.update(moveShipToPlanet(followShip, destPlanetId));
    }
  }

  return ok();
}
