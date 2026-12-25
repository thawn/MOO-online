import type { AiGameState, BuildShipAction } from '../types.js';
import {
  getOwnedStarIds,
  getBuildQueueForStar,
  getHomeworldStarId,
  getReachableStarIds,
  estimateOwnOffensiveFleetPower,
  countQueuedWarships,
  getDesiredWarshipCount,
} from '../scoring.js';
import { hasHostileContact, isUnderAttack } from '../treaties.js';
import { DEFAULT_AI_CONFIG, type AiConfig } from '../config.js';
import {
  findPlanetById,
  isScoutDesign,
  isWarshipDesign,
  isTroopTransportDesign,
} from '../helpers.js';
import {
  getReachableAttractiveColonyTargets,
  getReachableUnexploredStars,
  isInitialExpansionComplete,
} from '../expansion.js';
import {
  getColonizableTargets,
  getInvasionTargets,
  getColonizablePlanetsAtStar,
} from './targets.js';

/**
 * Check whether every owned planet has industry at or above max_industry.
 * The AI should not build non-essential ships until industry is maxed out
 * on all planets, since industry capacity determines GDP and production output.
 */
function allIndustryMaxed(state: AiGameState): boolean {
  return Object.values(state.planets).every(
    (p) =>
      p.owner_id !== state.player.id ||
      p.stats.max_industry === 0 ||
      p.industry >= p.stats.max_industry
  );
}

/**
 * Determine ship build actions based on expansion phase.
 */
export function getBuildActions(
  state: AiGameState,
  config: AiConfig = DEFAULT_AI_CONFIG
): BuildShipAction[] {
  const actions: BuildShipAction[] = [];
  const ownedStarIds = getOwnedStarIds(state);
  const homeworldStarId = getHomeworldStarId(state);
  const reachableStarIds = getReachableStarIds(state);

  const isAtWar = state.warState === 'war';
  const hostileContact = hasHostileContact(state, config);
  const underAttack = isUnderAttack(state);
  const expansionComplete = isInitialExpansionComplete(state, config);
  const offenseUnlocked = expansionComplete || hostileContact || underAttack;

  const industryMaxed = config.military.requireMaxIndustry ? allIndustryMaxed(state) : true;
  const industryGateBlocksMilitary =
    config.military.requireMaxIndustry &&
    !industryMaxed &&
    !expansionComplete &&
    !hostileContact &&
    !underAttack;

  const availableDesigns = state.shipDesigns.filter((d) => {
    if (d.owner_id !== state.player.id) return false;
    return true;
  });

  const colonyDesigns = availableDesigns.filter((d) =>
    d.components.some((c) => c === 'colony_base')
  );
  const colonyShipDesigns = colonyDesigns.filter((d) =>
    d.components.some((c) => c === 'ftl_drive')
  );
  const scoutDesigns = availableDesigns.filter((d) => isScoutDesign(d));
  const warDesigns = availableDesigns.filter((d) => isWarshipDesign(d));
  const transportDesigns = availableDesigns.filter((d) =>
    d.components.some((c) => c === 'colony_pod')
  );
  const troopTransportDesign = availableDesigns.find((d) => isTroopTransportDesign(d));
  const troopDesignIds = new Set(
    availableDesigns.filter((d) => isTroopTransportDesign(d)).map((d) => d.id)
  );
  const colonyBaseDesign = availableDesigns.find(
    (d) =>
      d.components.some((c) => c === 'colony_base') && !d.components.some((c) => c === 'ftl_drive')
  );

  const maxQueueItems = config.military.maxQueueItems;
  const buildAtStar = new Map<number, number>();
  for (const starId of ownedStarIds) {
    buildAtStar.set(starId, getBuildQueueForStar(state, starId).length);
  }

  const colonizableTargets = getColonizableTargets(state, config);
  const attractiveTargets = getReachableAttractiveColonyTargets(state, config);
  const colonizableAtOwnedStars = [...ownedStarIds].reduce((sum: number, sid: number) => {
    return sum + getColonizablePlanetsAtStar(state, sid).length;
  }, 0);
  const externalUncolonized = colonizableTargets.filter(
    (t) => reachableStarIds.has(t.starId) && !ownedStarIds.has(t.starId)
  ).length;
  const needsExpansion = externalUncolonized > 0 || colonizableAtOwnedStars > 0;

  const queueColonyBases = (attractiveOnly: boolean) => {
    if (!colonyBaseDesign) return;
    const attractiveByStar = new Map<number, number>();
    for (const target of attractiveTargets) {
      attractiveByStar.set(target.starId, (attractiveByStar.get(target.starId) ?? 0) + 1);
    }

    for (const ownedStarId of ownedStarIds) {
      const targetBasesAtStar = attractiveOnly
        ? (attractiveByStar.get(ownedStarId) ?? 0)
        : getColonizablePlanetsAtStar(state, ownedStarId).length;
      if (targetBasesAtStar === 0) continue;

      let activeAtStar = 0;
      for (const ship of state.ships) {
        const design = ship.design as { components: string[] } | undefined;
        if (
          design?.components.includes('colony_base') &&
          !design?.components.includes('ftl_drive') &&
          ship.location_type !== 'transit'
        ) {
          if (ship.location_type === 'star' && ship.location_id === ownedStarId) {
            activeAtStar++;
          } else if (ship.location_type === 'planet') {
            const planet = findPlanetById(state, ship.location_id);
            if (planet?.star_id === ownedStarId) activeAtStar++;
          }
        }
      }

      const queuedAtStar = getBuildQueueForStar(state, ownedStarId).filter(
        (item) => colonyBaseDesign.id === item.design_id
      ).length;

      const capacityAtStar = activeAtStar + queuedAtStar;
      const toBuild = targetBasesAtStar - capacityAtStar;

      for (let i = 0; i < toBuild; i++) {
        if ((buildAtStar.get(ownedStarId) ?? 0) >= maxQueueItems) break;
        actions.push({
          type: 'buildShip',
          starId: ownedStarId,
          designId: colonyBaseDesign.id,
        });
        buildAtStar.set(ownedStarId, (buildAtStar.get(ownedStarId) ?? 0) + 1);
      }
    }
  };

  const queueColonyShips = (attractiveOnly: boolean) => {
    const colonyDesign = colonyShipDesigns[0];
    if (!colonyDesign) return;

    const activeColonyShips = state.ships.filter((s) => {
      const design = s.design as { components: string[] } | undefined;
      return (
        design?.components.some((c) => c === 'colony_base') &&
        design?.components.some((c) => c === 'ftl_drive') &&
        s.location_type !== 'transit'
      );
    }).length;

    let queuedColonyShips = 0;
    const colonyShipDesignIds = new Set(colonyShipDesigns.map((d) => d.id));
    for (const [, queue] of Object.entries(state.shipBuildQueues)) {
      for (const item of queue) {
        if (colonyShipDesignIds.has(item.design_id)) queuedColonyShips++;
      }
    }

    let extTargets: number;
    let ownedStarTargets: number;
    if (attractiveOnly) {
      extTargets = attractiveTargets.filter(
        (t) => reachableStarIds.has(t.starId) && !ownedStarIds.has(t.starId)
      ).length;
      ownedStarTargets = attractiveTargets.filter((t) => ownedStarIds.has(t.starId)).length;
    } else {
      extTargets = externalUncolonized;
      ownedStarTargets = colonizableAtOwnedStars;
    }

    const localNeedsExpansion = extTargets > 0 || ownedStarTargets > 0;
    if (!localNeedsExpansion) return;
    const neededColonyShips = Math.max(
      extTargets + ownedStarTargets + config.military.colonyShipBuffer,
      localNeedsExpansion ? config.military.minColonyShips : 0
    );
    const warColonyCap = isAtWar ? config.military.warColonyShipCap : 0;
    const effectiveNeeded = isAtWar ? Math.min(neededColonyShips, warColonyCap) : neededColonyShips;
    let totalColonyCapacity = activeColonyShips + queuedColonyShips;

    for (const starId of ownedStarIds) {
      while (totalColonyCapacity < effectiveNeeded) {
        if ((buildAtStar.get(starId) ?? 0) >= maxQueueItems) break;
        actions.push({
          type: 'buildShip',
          starId,
          designId: colonyDesign.id,
        });
        buildAtStar.set(starId, (buildAtStar.get(starId) ?? 0) + 1);
        totalColonyCapacity++;
      }
      if (totalColonyCapacity >= effectiveNeeded) break;
    }
  };

  const queueScouts = () => {
    const unexploredReachable = getReachableUnexploredStars(state);
    if (unexploredReachable.length === 0) return;
    const scoutDesign = scoutDesigns[0];
    if (!scoutDesign) return;

    const activeScouts = state.ships.filter((s) => {
      if (s.owner_id !== state.player.id) return false;
      return isScoutDesign(s.design as { components: string[] } | undefined);
    }).length;

    const scoutDesignIds = new Set(scoutDesigns.map((d) => d.id));
    let queuedScouts = 0;
    for (const [, queue] of Object.entries(state.shipBuildQueues)) {
      for (const item of queue) {
        if (scoutDesignIds.has(item.design_id)) queuedScouts++;
      }
    }

    let totalScouts = activeScouts + queuedScouts;
    for (const starId of ownedStarIds) {
      while (totalScouts < config.military.maxScouts) {
        if ((buildAtStar.get(starId) ?? 0) >= maxQueueItems) break;
        actions.push({
          type: 'buildShip',
          starId,
          designId: scoutDesign.id,
        });
        buildAtStar.set(starId, (buildAtStar.get(starId) ?? 0) + 1);
        totalScouts++;
      }
      if (totalScouts >= config.military.maxScouts) break;
    }
  };

  const countTroopCapacity = () => {
    const activeTroopShips = state.ships.filter(
      (s) =>
        s.owner_id === state.player.id &&
        isTroopTransportDesign(s.design as { components: string[] } | undefined) &&
        (s.troops == null || s.troops > 0)
    ).length;

    let queuedTroopShips = 0;
    for (const [, queue] of Object.entries(state.shipBuildQueues)) {
      for (const item of queue) {
        if (troopDesignIds.has(item.design_id)) queuedTroopShips++;
      }
    }

    return activeTroopShips + queuedTroopShips;
  };

  const queueWarships = () => {
    const warDesign = warDesigns[0];
    if (!warDesign) return;

    const activeWarships = estimateOwnOffensiveFleetPower(state);
    const queuedWarships = countQueuedWarships(state);
    const desiredWarships = getDesiredWarshipCount(state, config);
    let totalWarCapacity = activeWarships + queuedWarships;
    if (totalWarCapacity >= desiredWarships) return;

    let reservedTroopSlots = 0;
    if (expansionComplete && troopTransportDesign) {
      reservedTroopSlots = Math.max(0, config.military.minTroopShips - countTroopCapacity());
    }
    const totalOpenQueueSlots = [...ownedStarIds].reduce(
      (sum, starId) => sum + Math.max(0, maxQueueItems - (buildAtStar.get(starId) ?? 0)),
      0
    );
    const maxNewWarships = Math.max(0, totalOpenQueueSlots - reservedTroopSlots);
    let newWarships = 0;

    for (const starId of ownedStarIds) {
      while (totalWarCapacity < desiredWarships && newWarships < maxNewWarships) {
        if ((buildAtStar.get(starId) ?? 0) >= maxQueueItems) break;
        actions.push({
          type: 'buildShip',
          starId,
          designId: warDesign.id,
        });
        buildAtStar.set(starId, (buildAtStar.get(starId) ?? 0) + 1);
        totalWarCapacity++;
        newWarships++;
      }
      if (totalWarCapacity >= desiredWarships) break;
    }
  };

  const queueTransports = (needed: number) => {
    if (!troopTransportDesign) return;
    let totalTroopCapacity = countTroopCapacity();
    for (const starId of ownedStarIds) {
      while (totalTroopCapacity < needed) {
        if ((buildAtStar.get(starId) ?? 0) >= maxQueueItems) break;
        actions.push({
          type: 'buildShip',
          starId,
          designId: troopTransportDesign.id,
        });
        buildAtStar.set(starId, (buildAtStar.get(starId) ?? 0) + 1);
        totalTroopCapacity++;
      }
      if (totalTroopCapacity >= needed) break;
    }
  };

  if (!expansionComplete) {
    queueColonyBases(true);
    queueScouts();
    queueColonyShips(true);
  }

  if (industryGateBlocksMilitary) {
    return actions;
  }

  if (offenseUnlocked) {
    queueWarships();

    if (troopTransportDesign) {
      const invasionTargets = getInvasionTargets(state, config);
      const reachableInvasionTargets = invasionTargets.filter((t) =>
        reachableStarIds.has(t.starId)
      ).length;

      if (isAtWar || state.warState === 'alert') {
        const neededTroopShips = Math.max(
          config.military.minTroopShips,
          reachableInvasionTargets,
          state.warState === 'war' ? config.military.warTroopShips : config.military.minTroopShips
        );
        queueTransports(neededTroopShips);
      } else if (invasionTargets.length > 0) {
        queueTransports(Math.max(config.military.minTroopShips, reachableInvasionTargets));
      } else if (expansionComplete) {
        queueTransports(config.military.minTroopShips);
      }
    }
  }

  if (offenseUnlocked) {
    queueScouts();
    queueColonyBases(false);
    queueColonyShips(false);
  }

  if (!expansionComplete && needsExpansion) {
    return actions;
  }

  const lowPopHomePlanets = Object.values(state.planets).filter(
    (p) => p.star_id === homeworldStarId && p.owner_id === state.player.id && p.population < 1
  );

  if (lowPopHomePlanets.length > 0) {
    const transportDesign = transportDesigns[0];
    if (transportDesign && homeworldStarId) {
      const activeTransports = state.ships.filter(
        (s) =>
          (s.design as { components: string[] } | undefined)?.components.includes('colony_pod') &&
          s.location_type !== 'transit'
      ).length;

      const toBuild = Math.max(0, lowPopHomePlanets.length - activeTransports);
      for (let i = 0; i < toBuild; i++) {
        if ((buildAtStar.get(homeworldStarId) ?? 0) >= maxQueueItems) {
          const nextStar = [...ownedStarIds].find(
            (sid) => (buildAtStar.get(sid) ?? 0) < maxQueueItems
          );
          if (!nextStar) break;
          actions.push({
            type: 'buildShip',
            starId: nextStar,
            designId: transportDesign.id,
          });
          buildAtStar.set(nextStar, (buildAtStar.get(nextStar) ?? 0) + 1);
        } else {
          actions.push({
            type: 'buildShip',
            starId: homeworldStarId,
            designId: transportDesign.id,
          });
          buildAtStar.set(homeworldStarId, (buildAtStar.get(homeworldStarId) ?? 0) + 1);
        }
      }
    }
  }

  return actions;
}
