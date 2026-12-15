import {
  designHasFTL,
  startFTLTransit,
  redirectFTLTransit,
  moveShipToPlanet,
  isPlayerBlockadedAtStar,
  computeShipAttack,
  treatyAllowsCombat,
} from '@mooo/shared';
import { computePlayerReachableStars } from './shipRange.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { breakTreatyWithOpponent } from './treatyEnforcement.js';
import { fail } from './types.js';
import type { ServiceResult } from './types.js';

export async function moveShip(
  playerId: number,
  shipId: number,
  destStarId?: number | null,
  destPlanetId?: number | null,
  ignoreTreaty?: boolean
): Promise<ServiceResult> {
  if (destStarId == null && destPlanetId == null)
    return fail(400, 'Either dest_star_id or dest_planet_id is required');

  const ship = await ShipsRepo.getById(shipId);
  if (!ship) return fail(404, `Ship ${shipId} not found`);
  if (ship.owner_id !== playerId)
    return fail(403, `Ship ${shipId} does not belong to player ${playerId}`);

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

    const rangeResult = await computePlayerReachableStars(playerId, {
      excludeBlockadedStars: true,
    });
    if (!rangeResult.ok) return rangeResult;

    const { reachableStarIds } = rangeResult.data;

    // Stranded check: ship at a unreachable star cannot depart (in-transit ships are not stranded)
    if (ship.location_type === 'star' && !reachableStarIds.has(ship.location_id))
      return fail(403, 'Ship is stranded — this system is not reachable from your territory');

    if (!reachableStarIds.has(destStar.id))
      return fail(400, 'Destination star is beyond maximum ship range');

    // Enforce treaty: check for NAG+ pacts with armed ships heading into enemy stars
    {
      const componentConfigs = await GameConfigRepo.getShipComponents();
      const allDesigns = await ShipDesignsRepo.getAll();
      const designsById = new Map(allDesigns.map((d) => [d.id, d]));
      // Check if any moving ship (lead + fleet) is armed
      const shipsToCheck =
        fleetShipIds.length > 0
          ? await Promise.all(
              fleetShipIds.map(async (fid) => {
                const fs = await ShipsRepo.getById(fid);
                if (!fs) return null;
                return { ship: fs, design: designsById.get(fs.design_id) };
              })
            )
          : [{ ship, design: designsById.get(ship.design_id) }];
      const hasArmed = shipsToCheck.some(
        (s) => s?.design && computeShipAttack(s.design.components, componentConfigs) > 0
      );
      if (hasArmed) {
        const allPlanets = await PlanetsRepo.getAll();
        const enemyOwners = [
          ...new Set(
            allPlanets
              .filter(
                (p) => p.star_id === destStarId && p.owner_id !== null && p.owner_id !== playerId
              )
              .map((p) => p.owner_id as number)
          ),
        ];
        for (const enemyOwner of enemyOwners) {
          const treaty = await TreatiesRepo.getPlayerTreaty(playerId, enemyOwner);
          if (treaty && !treatyAllowsCombat(treaty.treatyType)) {
            if (!ignoreTreaty) {
              return fail(
                403,
                'Cannot move armed ships while a non-aggression pact is active with the star system owner. ' +
                  'Authorize the action to break the pact.'
              );
            }
            await breakTreatyWithOpponent(playerId, enemyOwner);
          }
        }
      }
    }

    let updated;
    if (ship.location_type === 'transit') {
      const player = await PlayersRepo.getById(playerId);
      if (!player) return fail(404, `Player ${playerId} not found`);
      if (player.can_redirect_ships !== 1)
        return fail(403, 'Player cannot redirect ships in transit');
      const originStar = allStars.find((s) => s.id === ship.location_id);
      if (!originStar) return fail(400, 'Ship origin star not found');
      const currentDestStar =
        ship.dest_star_id != null ? allStars.find((s) => s.id === ship.dest_star_id) : null;
      if (!currentDestStar) return fail(400, 'Ship current destination star not found');
      updated = redirectFTLTransit(ship, originStar, currentDestStar, destStarId);
    } else if (ship.location_type === 'star') {
      const componentConfigs = await GameConfigRepo.getShipComponents();
      const allShips = await ShipsRepo.getAll();
      const allDesigns = await ShipDesignsRepo.getAll();
      const designsById = new Map(allDesigns.map((d) => [d.id, d]));
      const enrichedShips = allShips.map((s) => ({ ...s, design: designsById.get(s.design_id) }));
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
        const followCurrentDestStar =
          followShip.dest_star_id != null
            ? allStars.find((s) => s.id === followShip.dest_star_id)
            : null;
        if (!followCurrentDestStar) continue;
        followUpdated = redirectFTLTransit(
          followShip,
          followOriginStar,
          followCurrentDestStar,
          destStarId
        );
      } else if (followShip.location_type === 'star') {
        const followOriginStar = allStars.find((s) => s.id === followShip.location_id);
        if (!followOriginStar) continue;
        followUpdated = startFTLTransit(followShip, destStarId, followOriginStar);
        followUpdated = { ...followUpdated, dispatched_this_turn: 1, is_blockading: false };
      } else if (followShip.location_type === 'planet') {
        continue;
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

    await ShipsRepo.unassignFleet(shipId);
    const updated = { ...moveShipToPlanet(ship, destPlanetId), fleet_id: null };
    await ShipsRepo.update(updated);
  }

  return { ok: true, data: undefined };
}
