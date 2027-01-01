import { isEnvironmentColonizable, shipLoadedTroops } from '@mooo/shared';
import type { AiGameState, MoveShipAction } from '../types.js';
import type { AiPlanningContext } from '../planningContext.js';
import { resolvePlanningContext } from '../planningContext.js';
import { getEnemyArmedStarIds } from '../military.js';
import { getHomeworldStarId, starDistance } from '../stateView.js';
import { getOffensiveOpponentIds, isHostileOpponent, isTreatyBlockingAttack } from '../treaties.js';
import {
  findPlanetById,
  getShipStarId,
  sortNonFtlFirst,
  isScoutDesign,
  isWarshipDesign,
} from '../helpers.js';
import { isInitialExpansionComplete } from '../expansion.js';
import { getColonizableTargets, getInvasionTargets } from './targets.js';
import { DEFAULT_AI_CONFIG, type AiConfig } from '../config.js';

function shipHasFtl(ship: { design?: { components: string[] } }): boolean {
  return ship.design?.components.includes('ftl_drive') ?? false;
}

export interface MovementReservations {
  shipIds?: Set<number>;
  planetIds?: Set<number>;
}

/**
 * Determine ship movement actions for the AI.
 */
export function getMovementActions(
  input: AiGameState | AiPlanningContext,
  config: AiConfig = DEFAULT_AI_CONFIG,
  reservations: MovementReservations = {}
): MoveShipAction[] {
  const context = resolvePlanningContext(input, config);
  const state = context.state;
  const actions: MoveShipAction[] = [];
  const starsById = context.starsById;
  const ownedStarIds = context.ownedStarIds;
  const reachableStarIds = context.reachableStarIds;
  const exploredStarIds = context.exploredStarIds;
  const armedEnemyStarIds = getEnemyArmedStarIds(context);
  const expansionComplete = isInitialExpansionComplete(context, config);

  // Track which ships have been assigned a task (including colonize/transfer reservations)
  const usedShipIds = new Set<number>(reservations.shipIds ?? []);
  for (const shipId of context.inventory.consumedShipIdsView()) usedShipIds.add(shipId);

  // Get colonizable targets for colony ships
  const targets = getColonizableTargets(context, config);
  // Track which planets have been assigned to a ship this turn to avoid double-assigning
  const assignedPlanetIds = new Set<number>(reservations.planetIds ?? []);

  // Stars the player already owns, has ships at, or has ships heading to
  const claimedStarIds = new Set<number>(ownedStarIds);
  for (const ship of state.ships) {
    if (ship.location_type === 'transit') {
      if (ship.dest_star_id != null) claimedStarIds.add(ship.dest_star_id);
      continue;
    }
    const starId = getShipStarId(context, ship);
    if (starId != null) claimedStarIds.add(starId);
  }

  // 1. Colony ships: send to star with best colonizable planet in reachable area
  // Prefer non-FTL colony bases so they're used up first at the current star
  const colonyShips = state.ships
    .filter((s) => {
      if (usedShipIds.has(s.id) || s.location_type === 'transit') return false;
      const design = s.design as { components: string[] } | undefined;
      return design?.components.includes('colony_base');
    })
    .sort((a, b) => sortNonFtlFirst(a, b));

  for (const ship of colonyShips) {
    const shipStarId = getShipStarId(context, ship);
    if (!shipStarId) continue;
    const shipStar = starsById.get(shipStarId);
    if (!shipStar) continue;

    // Find best reachable, unassigned target. Sort by:
    // 1. Prefer completely uncolonized stars (no AI planets)
    // 2. Among those, pick nearest to minimize transit time
    const reachableUnassigned = targets.filter(
      (t) =>
        reachableStarIds.has(t.starId) &&
        !assignedPlanetIds.has(t.planetId) &&
        (shipHasFtl(ship) || t.starId === shipStarId)
    );
    // Sort: prefer unowned stars first, then by distance (nearest first)
    reachableUnassigned.sort((a, b) => {
      const aOwned = ownedStarIds.has(a.starId) ? 0 : 1;
      const bOwned = ownedStarIds.has(b.starId) ? 0 : 1;
      if (aOwned !== bOwned) return bOwned - aOwned;
      const aDist = starDistance(shipStar, starsById.get(a.starId)!);
      const bDist = starDistance(shipStar, starsById.get(b.starId)!);
      return aDist - bDist;
    });
    const bestTarget = reachableUnassigned[0];

    let destStarId: number | null = bestTarget?.starId ?? null;
    let destPlanetId: number | null = null;

    // If the target is at the same star, move directly to the planet
    if (destStarId && destStarId === shipStarId) {
      destPlanetId = bestTarget!.planetId;
    }

    // If no colonizable target, send to nearest unclaimed unexplored star instead
    // (skip armed enemy stars and stars already targeted by another ship)
    if (!destStarId && shipHasFtl(ship)) {
      const unexploredReachable = state.stars.filter(
        (s) =>
          !exploredStarIds.has(s.id) &&
          !claimedStarIds.has(s.id) &&
          reachableStarIds.has(s.id) &&
          !armedEnemyStarIds.has(s.id)
      );
      if (unexploredReachable.length > 0) {
        // Sort by distance, pick nearest
        unexploredReachable.sort((a, b) => starDistance(shipStar, a) - starDistance(shipStar, b));
        destStarId = unexploredReachable[0].id;
      }
    }

    if (destStarId && !shipHasFtl(ship) && destStarId !== shipStarId) {
      destStarId = null;
      destPlanetId = null;
    }

    if (destStarId) {
      if (destPlanetId) {
        actions.push({
          type: 'moveShip',
          detachFromFleet: true,
          shipId: ship.id,
          destPlanetId,
        });
      } else {
        actions.push({
          type: 'moveShip',
          detachFromFleet: true,
          shipId: ship.id,
          destStarId,
        });
      }
      if (bestTarget) assignedPlanetIds.add(bestTarget.planetId);
      claimedStarIds.add(destStarId);
      usedShipIds.add(ship.id);
    }
  }

  // 2. Colonist transports: send to homeworld star if there are low-pop planets there
  // Prefer non-FTL transports so they're used up first at the current star
  const transportShips = state.ships
    .filter((s) => {
      if (usedShipIds.has(s.id) || s.location_type === 'transit') return false;
      const design = s.design as { components: string[] } | undefined;
      return design?.components.includes('colony_pod');
    })
    .sort((a, b) => sortNonFtlFirst(a, b));

  const homeworldStarId = getHomeworldStarId(state);
  if (homeworldStarId) {
    const lowPopOwnedPlanets = Object.values(state.planets).filter(
      (p) => p.star_id === homeworldStarId && p.owner_id === state.player.id && p.population < 1
    );

    for (const ship of transportShips) {
      if (lowPopOwnedPlanets.length === 0) break;
      const shipStarId = getShipStarId(context, ship);

      if (
        shipStarId &&
        shipStarId !== homeworldStarId &&
        reachableStarIds.has(homeworldStarId) &&
        shipHasFtl(ship)
      ) {
        actions.push({
          type: 'moveShip',
          detachFromFleet: true,
          shipId: ship.id,
          destStarId: homeworldStarId,
        });
        usedShipIds.add(ship.id);
      } else if (shipStarId === homeworldStarId) {
        usedShipIds.add(ship.id);
      }
    }
  }

  // 3. Troop transports: execute active campaign targets first, then fall
  // back to the legacy invasion target selection when no campaign is active.
  // Prefer non-FTL troop transports so they're used up first at the current star.
  const troopTransports = state.ships
    .filter((s) => {
      if (usedShipIds.has(s.id) || s.location_type === 'transit') return false;
      if (s.troops != null && s.troops <= 0) return false;
      const design = s.design as { components: string[] } | undefined;
      return design?.components.includes('troop_pod');
    })
    .sort((a, b) => sortNonFtlFirst(a, b));

  const invasionTargets = getInvasionTargets(context, config);
  const assignedInvasionPlanets = new Set<number>();
  const offensiveOpponentIds = getOffensiveOpponentIds(context, config);
  const activeCampaigns = context.activeCampaignNeeds;
  const campaignRemaining = activeCampaigns.flatMap((active) =>
    active.needs.map((need) => ({ ...need, remaining: need.requiredTroops }))
  );

  // Subtract troops already heading to a campaign target, and skip ships
  // already orbiting the target planet (they will invade this turn).
  if (campaignRemaining.length > 0) {
    for (const ship of state.ships) {
      if (ship.owner_id !== state.player.id) continue;
      const loaded = shipLoadedTroops(ship, state.shipComponents);
      if (loaded <= 0) continue;
      const design = ship.design as { components: string[] } | undefined;
      if (!design?.components.includes('troop_pod')) continue;

      if (ship.location_type === 'planet') {
        const need = campaignRemaining.find((n) => n.planet.id === ship.location_id);
        if (need) {
          need.remaining = Math.max(0, need.remaining - loaded);
          assignedInvasionPlanets.add(need.planet.id);
          usedShipIds.add(ship.id);
        }
      } else if (ship.location_type === 'transit' && ship.dest_star_id != null) {
        const need = campaignRemaining.find((n) => n.starId === ship.dest_star_id);
        if (need) need.remaining = Math.max(0, need.remaining - loaded);
      }
    }
  }

  for (const ship of troopTransports) {
    const shipStarId = getShipStarId(context, ship);
    if (!shipStarId) continue;
    const shipStar = starsById.get(shipStarId);
    if (!shipStar) continue;

    if (campaignRemaining.length > 0) {
      const loaded = shipLoadedTroops(ship, state.shipComponents);
      if (loaded <= 0) continue;
      const design = ship.design as { components: string[] } | undefined;
      const hasFtl = design?.components.includes('ftl_drive') ?? false;
      const needIndex = campaignRemaining.findIndex((need) => {
        if (need.remaining <= 0) return false;
        const targetAlreadyAssigned = assignedInvasionPlanets.has(need.planet.id);
        if (
          config.military.maxInvasionTargets > 0 &&
          !targetAlreadyAssigned &&
          assignedInvasionPlanets.size >= config.military.maxInvasionTargets
        ) {
          return false;
        }
        if (need.starId === shipStarId) return true;
        return hasFtl && reachableStarIds.has(need.starId);
      });
      if (needIndex < 0) continue;
      const need = campaignRemaining[needIndex];
      if (need.starId === shipStarId) {
        actions.push({
          type: 'moveShip',
          detachFromFleet: true,
          shipId: ship.id,
          destPlanetId: need.planet.id,
        });
      } else {
        actions.push({
          type: 'moveShip',
          detachFromFleet: true,
          shipId: ship.id,
          destStarId: need.starId,
        });
      }
      need.remaining = Math.max(0, need.remaining - loaded);
      assignedInvasionPlanets.add(need.planet.id);
      usedShipIds.add(ship.id);
      continue;
    }

    // Legacy path for wars started without a persisted campaign.
    if (
      config.military.maxInvasionTargets > 0 &&
      assignedInvasionPlanets.size >= config.military.maxInvasionTargets
    ) {
      break;
    }
    const hasFtl = shipHasFtl(ship);
    const reachableTargets = invasionTargets.filter(
      (t) =>
        reachableStarIds.has(t.starId) &&
        !assignedInvasionPlanets.has(t.planetId) &&
        (hasFtl || t.starId === shipStarId)
    );
    const invasionDistanceWeight = 10;
    reachableTargets.sort((a, b) => {
      const aDist = starDistance(shipStar, starsById.get(a.starId)!);
      const bDist = starDistance(shipStar, starsById.get(b.starId)!);
      return b.score - bDist * invasionDistanceWeight - (a.score - aDist * invasionDistanceWeight);
    });
    const bestTarget = reachableTargets[0];

    if (bestTarget) {
      const destStarId = bestTarget.starId;
      if (destStarId === shipStarId) {
        actions.push({
          type: 'moveShip',
          detachFromFleet: true,
          shipId: ship.id,
          destPlanetId: bestTarget.planetId,
        });
      } else {
        actions.push({
          type: 'moveShip',
          detachFromFleet: true,
          shipId: ship.id,
          destStarId,
        });
      }
      assignedInvasionPlanets.add(bestTarget.planetId);
      usedShipIds.add(ship.id);
    }
  }

  // 4. Warships: move toward enemy ships to engage, escort troop transports,
  // and establish blockades at enemy systems
  const warships = state.ships.filter((s) => {
    if (usedShipIds.has(s.id) || s.location_type === 'transit') return false;
    return isWarshipDesign(s.design as { components: string[] } | undefined, state.shipComponents);
  });

  // Build set of star IDs where troop transports are headed (escort priority)
  const escortStarIds = new Set<number>();
  for (const active of activeCampaigns) {
    for (const starId of active.targetStarIds) escortStarIds.add(starId);
  }
  for (const ship of state.ships) {
    if (ship.troops != null && ship.troops <= 0) continue;
    const design = ship.design as { components: string[] } | undefined;
    if (design?.components.includes('troop_pod') && ship.location_type === 'transit') {
      if (ship.dest_star_id != null) escortStarIds.add(ship.dest_star_id);
    }
  }

  // Build set of star IDs where enemy ships are detected or spotted
  const enemyStarIds = new Set<number>();
  for (const eship of state.detectedEnemyShips) {
    if (
      !isHostileOpponent(context, eship.owner_id) ||
      isTreatyBlockingAttack(context, eship.owner_id, config)
    )
      continue;
    if (eship.location_type === 'star') {
      enemyStarIds.add(eship.location_id);
    } else if (eship.location_type === 'planet') {
      const ep = findPlanetById(context, eship.location_id);
      if (ep) enemyStarIds.add(ep.star_id);
    }
  }
  for (const eship of state.spottedEnemyShips) {
    if (
      !isHostileOpponent(context, eship.owner_id) ||
      isTreatyBlockingAttack(context, eship.owner_id, config)
    )
      continue;
    let starId: number | null = null;
    if (eship.location_type === 'star') {
      starId = eship.location_id;
    } else if (eship.location_type === 'planet') {
      const ep = findPlanetById(context, eship.location_id);
      starId = ep?.star_id ?? eship.star_id ?? null;
    } else if (eship.star_id != null) {
      starId = eship.star_id;
    }
    if (starId != null) enemyStarIds.add(starId);
  }

  // Stars of visibly weaker opponents are offensive targets even when no enemy
  // ships are currently detected there — send warships to clear the system.
  for (const target of invasionTargets) {
    const planet = findPlanetById(context, target.planetId);
    if (
      planet?.owner_id != null &&
      offensiveOpponentIds.has(planet.owner_id) &&
      isHostileOpponent(context, planet.owner_id)
    ) {
      enemyStarIds.add(target.starId);
    }
  }

  for (const ship of warships) {
    const shipStarId = getShipStarId(context, ship);
    if (!shipStarId) continue;
    const shipStar = starsById.get(shipStarId);
    if (!shipStar) continue;

    let bestDestStar: (typeof state.stars)[0] | null = null;
    let bestDist = Infinity;

    // Priority 1: escort — stars where troop transports are headed
    for (const escortId of escortStarIds) {
      if (escortId === shipStarId) continue;
      if (!reachableStarIds.has(escortId)) continue;
      const target = starsById.get(escortId);
      if (!target) continue;
      const dist = starDistance(shipStar, target);
      if (dist < bestDist) {
        bestDist = dist;
        bestDestStar = target;
      }
    }

    // Priority 2: engage — stars with detected enemy ships
    if (!bestDestStar || bestDist > 10) {
      for (const enId of enemyStarIds) {
        if (enId === shipStarId) continue;
        if (!reachableStarIds.has(enId)) continue;
        const target = starsById.get(enId);
        if (!target) continue;
        const dist = starDistance(shipStar, target);
        if (dist < bestDist) {
          bestDist = dist;
          bestDestStar = target;
        }
      }
    }

    if (!bestDestStar && expansionComplete && enemyStarIds.size === 0 && escortStarIds.size === 0) {
      for (const star of state.stars) {
        if (exploredStarIds.has(star.id)) continue;
        if (!reachableStarIds.has(star.id)) continue;
        if (armedEnemyStarIds.has(star.id)) continue;
        if (star.id === shipStarId) continue;
        const dist = starDistance(shipStar, star);
        if (dist < bestDist) {
          bestDist = dist;
          bestDestStar = star;
        }
      }
    }

    if (bestDestStar && shipHasFtl(ship)) {
      actions.push({
        type: 'moveShip',
        detachFromFleet: true,
        shipId: ship.id,
        destStarId: bestDestStar.id,
      });
      usedShipIds.add(ship.id);
    }
  }

  // 5. Scouts: send to explore reachable unexplored stars, or
  // to nearest unowned star with colonizable planets
  const scouts = state.ships.filter((s) => {
    if (usedShipIds.has(s.id) || s.location_type === 'transit') return false;
    return isScoutDesign(s.design as { components: string[] } | undefined, state.shipComponents);
  });

  for (const ship of scouts) {
    const currentStarId =
      ship.location_type === 'star'
        ? ship.location_id
        : ship.location_type === 'planet'
          ? starsById.get(ship.location_id)?.id
          : null;
    if (!currentStarId) continue;
    const currentStar = starsById.get(currentStarId);
    if (!currentStar) continue;

    // First priority: nearest unclaimed unexplored star (skip armed enemy stars)
    let bestDest: (typeof state.stars)[0] | null = null;
    let bestDist = Infinity;
    const unexploredReachable = state.stars.filter(
      (s) =>
        !exploredStarIds.has(s.id) &&
        !claimedStarIds.has(s.id) &&
        reachableStarIds.has(s.id) &&
        !armedEnemyStarIds.has(s.id)
    );
    for (const star of unexploredReachable) {
      const dist = starDistance(currentStar, star);
      if (dist < bestDist) {
        bestDist = dist;
        bestDest = star;
      }
    }

    // Second priority: nearest unowned star with colonizable planets that no other player ship is heading to (skip armed enemy stars)
    if (!bestDest) {
      const unownedReachable = state.stars.filter(
        (s) =>
          !ownedStarIds.has(s.id) &&
          !claimedStarIds.has(s.id) &&
          reachableStarIds.has(s.id) &&
          !armedEnemyStarIds.has(s.id)
      );
      for (const star of unownedReachable) {
        // Check if this star has any colonizable planets
        const hasColonizable = Object.values(state.exploredPlanets).some(
          (p) =>
            p.star_id === star.id &&
            p.owner_id === null &&
            isEnvironmentColonizable(p.environment, state.player)
        );
        if (!hasColonizable) continue;
        const dist = starDistance(currentStar, star);
        if (dist < bestDist) {
          bestDist = dist;
          bestDest = star;
        }
      }
    }

    if (bestDest) {
      actions.push({
        type: 'moveShip',
        detachFromFleet: true,
        shipId: ship.id,
        destStarId: bestDest.id,
      });
      usedShipIds.add(ship.id);
      claimedStarIds.add(bestDest.id);
    }
  }

  return actions;
}
