import {
  designHasFTL,
  startFTLTransit,
  redirectFTLTransit,
  moveShipToPlanet,
  isPlayerBlockadedAtStar,
  computeShipAttack,
  treatyAllowsCombat,
  serializeAttackTargets,
  getPresentOwnersAtStar,
  computeShipWarpStatus,
} from '@mooo/shared';
import { computePlayerReachableStars } from './shipRange.js';
import { recordExplorationForPlayer } from './exploration.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { breakTreatyWithOpponent } from './treatyEnforcement.js';
import { loadTreatyMap } from './treaties.js';
import { buildWarpDisruptorFields, makeFieldProtectionChecker } from './warpFields.js';
import { loadConfigSnapshot } from './configSnapshot.js';
import { enrichShips, loadShipViewContext } from './shipView.js';
import { fail } from './types.js';
import type { ServiceResult } from './types.js';

export async function moveShip(
  playerId: number,
  shipId: number,
  destStarId?: number | null,
  destPlanetId?: number | null,
  ignoreTreaty?: boolean,
  detachFromFleet?: boolean,
  targetOwnerIds?: number[]
): Promise<ServiceResult> {
  if (destStarId == null && destPlanetId == null)
    return fail(400, 'Either dest_star_id or dest_planet_id is required');

  const [config, view] = await Promise.all([loadConfigSnapshot(), loadShipViewContext()]);
  const ship = view.ships.find((s) => s.id === shipId);
  if (!ship) return fail(404, `Ship ${shipId} not found`);
  if (ship.owner_id !== playerId)
    return fail(403, `Ship ${shipId} does not belong to player ${playerId}`);

  const design = view.designsById.get(ship.design_id);
  const allStars = [...view.starsById.values()];
  const designsById = view.designsById;

  // Gather fleet ships for all-or-nothing moves (individual detach moves only this ship)
  const fleetShips =
    !detachFromFleet && ship.fleet_id != null
      ? view.ships.filter((s) => s.fleet_id === ship.fleet_id)
      : [];

  if (destStarId != null) {
    if (!design || !designHasFTL(design)) return fail(400, 'Ship does not have an FTL drive');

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

    if (targetOwnerIds !== undefined) {
      if (
        !Array.isArray(targetOwnerIds) ||
        targetOwnerIds.some((id) => !Number.isInteger(id) || id <= 0)
      ) {
        return fail(400, 'target_owner_ids must be an array of positive player IDs');
      }
    }
    const hasExplicitTargets = targetOwnerIds !== undefined;
    const explicitTargets = hasExplicitTargets
      ? [...new Set(targetOwnerIds!.filter((id) => id !== playerId))].sort((a, b) => a - b)
      : null;
    const serializedTargets = hasExplicitTargets ? serializeAttackTargets(explicitTargets) : null;

    // Enforce treaty: check for NAG+ pacts with armed ships heading into enemy stars
    {
      const componentConfigs = config.componentConfigs;
      const shipsToCheck =
        fleetShips.length > 0
          ? fleetShips.map((fs) => ({ ship: fs, design: designsById.get(fs.design_id) }))
          : [{ ship, design: designsById.get(ship.design_id) }];
      const hasArmed = shipsToCheck.some(
        (s) => s?.design && computeShipAttack(s.design.components, componentConfigs) > 0
      );
      if (hasArmed) {
        const presentOwners = getPresentOwnersAtStar(
          destStarId,
          playerId,
          [...view.planetsById.values()],
          view.ships
        );
        if (hasExplicitTargets) {
          for (const ownerId of explicitTargets!) {
            if (!presentOwners.includes(ownerId)) {
              return fail(400, `Player ${ownerId} is not present at star ${destStarId}`);
            }
          }
          // Explicit target selection authorizes breaking NAP+ pacts with selected owners only.
          for (const ownerId of explicitTargets!) {
            const treaty = await TreatiesRepo.getPlayerTreaty(playerId, ownerId);
            if (treaty && !treatyAllowsCombat(treaty.treatyType)) {
              await breakTreatyWithOpponent(playerId, ownerId);
            }
          }
        } else {
          const protectedOwners: number[] = [];
          for (const enemyOwner of presentOwners) {
            const treaty = await TreatiesRepo.getPlayerTreaty(playerId, enemyOwner);
            if (treaty && !treatyAllowsCombat(treaty.treatyType)) protectedOwners.push(enemyOwner);
          }
          if (protectedOwners.length > 0) {
            if (!ignoreTreaty) {
              return {
                ok: false,
                status: 409,
                message:
                  'Cannot move armed ships while a non-aggression pact is active with a player at the destination. ' +
                  'Choose attack targets or authorize breaking the pact.',
                treaty_conflict: {
                  target_star_id: destStarId,
                  present_owner_ids: presentOwners,
                  protected_owner_ids: protectedOwners,
                },
              };
            }
            for (const enemyOwner of protectedOwners) {
              await breakTreatyWithOpponent(playerId, enemyOwner);
            }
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
      if (player.deep_warp_bubble === 1) {
        const [allPlayers, treatyMap] = await Promise.all([PlayersRepo.getAll(), loadTreatyMap()]);
        const fields = buildWarpDisruptorFields(
          allPlayers,
          [...view.planetsById.values()],
          view.starsById
        );
        const redirectedShips = [
          ship,
          ...(detachFromFleet
            ? []
            : fleetShips.filter((fs) => fs.id !== shipId && fs.location_type === 'transit')),
        ];
        for (const candidate of redirectedShips) {
          if (candidate.location_type !== 'transit') continue;
          const candidateOrigin = allStars.find((s) => s.id === candidate.location_id);
          const candidateDest =
            candidate.dest_star_id != null
              ? allStars.find((s) => s.id === candidate.dest_star_id)
              : null;
          if (!candidateOrigin || !candidateDest) continue;
          const status = computeShipWarpStatus(candidate, candidateOrigin, candidateDest, fields, {
            hasDeepWarpBubble: true,
            isProtected: makeFieldProtectionChecker(candidate.owner_id, treatyMap),
          });
          if (status.redirectBlocked) {
            return fail(403, 'Cannot redirect a ship under the effect of a warp field disruptor');
          }
        }
      }
      updated = redirectFTLTransit(ship, originStar, currentDestStar, destStarId);
    } else if (ship.location_type === 'star') {
      const componentConfigs = config.componentConfigs;
      const enrichedShips = enrichShips(view.ships, designsById, view.planetsById);
      if (isPlayerBlockadedAtStar(enrichedShips, ship.location_id, playerId, componentConfigs))
        return fail(403, 'Cannot depart — this star system is under enemy blockade');
      const originStar = allStars.find((s) => s.id === ship.location_id);
      if (!originStar) return fail(400, 'Ship origin star not found');
      updated = startFTLTransit(ship, destStarId, originStar);
      updated = { ...updated, dispatched_this_turn: 1, is_blockading: false };
    } else {
      return fail(400, 'Ship must be at a star or in transit to initiate FTL move');
    }
    if (detachFromFleet && ship.fleet_id != null) {
      await ShipsRepo.unassignFleet(shipId);
      updated = { ...updated, fleet_id: null };
    }
    updated = { ...updated, attack_targets: serializedTargets };
    await ShipsRepo.update(updated);

    // Move fleet followers
    for (const followShip of fleetShips) {
      if (followShip.id === shipId) continue;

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
      followUpdated = { ...followUpdated, attack_targets: serializedTargets };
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

  await recordExplorationForPlayer(playerId);
  return { ok: true, data: undefined };
}
