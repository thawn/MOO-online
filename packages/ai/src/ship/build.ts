import type { AiGameState, BuildShipAction } from '../types.js';
import {
  getOwnedStarIds,
  getBuildQueueForStar,
  getHomeworldStarId,
  getReachableStarIds,
  estimateVisibleEnemyMilitary,
} from '../scoring.js';
import { getOffensiveOpponentIds, isTreatyBlockingAttack } from '../treaties.js';
import { DEFAULT_AI_CONFIG, type AiConfig } from '../config.js';
import { getExploredStarIds, findPlanetById } from '../helpers.js';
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
  const turn = state.turn;
  const homeworldStarId = getHomeworldStarId(state);
  const reachableStarIds = getReachableStarIds(state);

  // Industry must be maxed on all owned planets before building most ships.
  // Colony bases are exempt because they unlock new GDP-producing planets.
  const industryMaxed = config.military.requireMaxIndustry ? allIndustryMaxed(state) : true;

  // Find available designs
  const availableDesigns = state.shipDesigns.filter((d) => {
    if (d.owner_id !== state.player.id) return false;
    return true;
  });

  const colonyDesigns = availableDesigns.filter((d) =>
    d.components.some((c) => c === 'colony_base')
  );
  const scoutDesigns = availableDesigns.filter(
    (d) =>
      !d.components.some((c) => c === 'colony_base') &&
      !d.components.some((c) => c === 'colony_pod') &&
      d.components.some((c) => c === 'ftl_drive')
  );
  const warDesigns = availableDesigns.filter((d) => d.components.some((c) => c.includes('weapon')));
  const transportDesigns = availableDesigns.filter((d) =>
    d.components.some((c) => c === 'colony_pod')
  );
  const colonyBaseDesign = availableDesigns.find(
    (d) =>
      d.components.some((c) => c === 'colony_base') && !d.components.some((c) => c === 'ftl_drive')
  );

  // Limit: max 3 items in queue per star to allow faster build throughput
  const maxQueueItems = config.military.maxQueueItems;
  const buildAtStar = new Map<number, number>();
  for (const starId of ownedStarIds) {
    buildAtStar.set(starId, getBuildQueueForStar(state, starId).length);
  }

  // Count active colony ships (FTL-capable, at star or planet, not in transit)
  const activeColonyShips = state.ships.filter((s) => {
    const design = s.design as { components: string[] } | undefined;
    return (
      design?.components.some((c) => c === 'colony_base') &&
      design?.components.some((c) => c === 'ftl_drive') &&
      s.location_type !== 'transit'
    );
  }).length;

  // Count FTL colony ships in build queue
  let queuedColonyShips = 0;
  const colonyShipDesigns = colonyDesigns.filter((d) =>
    d.components.some((c) => c === 'ftl_drive')
  );
  for (const [, queue] of Object.entries(state.shipBuildQueues)) {
    for (const item of queue) {
      if (colonyShipDesigns.some((d) => d.id === item.design_id)) {
        queuedColonyShips++;
      }
    }
  }

  const colonizableTargets = getColonizableTargets(state);

  // ── Build phase priority (highest to lowest) ──
  // 1. Colony bases (stationary, cheapest) for planets at owned stars
  // 2. Colony ships (FTL) for external expansion targets
  // 3. Transports for pop boosting
  // Colony bases are #1 — cheaper, enable immediate GDP growth.
  // Stops per-star when all colonizable planets in that system are colonized.
  // Colony ships are primarily for completely uncolonized star systems.

  // Count total colonizable at owned stars and at reachable external stars
  const colonizableAtOwnedStars = [...ownedStarIds].reduce((sum: number, sid: number) => {
    return sum + getColonizablePlanetsAtStar(state, sid).length;
  }, 0);

  // ── Colony bases (stationary, per owned star) — highest priority ──
  // Hard limit: exactly as many colony bases as uncolonized planets with
  // colonizable environments at each owned star.
  if (colonyBaseDesign) {
    for (const ownedStarId of ownedStarIds) {
      const colonizableAtStar = getColonizablePlanetsAtStar(state, ownedStarId);
      const targetBasesAtStar = colonizableAtStar.length;
      if (targetBasesAtStar === 0) continue;

      // Count active colony bases at this star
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

      // Count queued colony bases at this star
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
  }

  // ── Colony ships (FTL) for external expansion — fill remaining queue capacity ──
  // Skip non-colony-base builds until all owned planets have maxed industry.
  // Colony ships are exempt since they enable new GDP-producing planets.
  const isAtWar = state.warState === 'war';
  let totalColonyCapacity = activeColonyShips + queuedColonyShips;
  // Build colony ships when there are external colonizable targets,
  // planets at owned stars needing colony ships, or unexplored stars to scout.
  // During war, continue building colony ships at a reduced rate to maintain
  // expansion pressure without starving military production.
  const externalUncolonized = colonizableTargets.filter(
    (t: { starId: number }) => reachableStarIds.has(t.starId) && !ownedStarIds.has(t.starId)
  ).length;
  const needsExpansion = externalUncolonized > 0 || colonizableAtOwnedStars > 0;
  // Build enough colony ships for all external targets + buffer for transit overlap
  const neededColonyShips = Math.max(
    externalUncolonized + colonizableAtOwnedStars + config.military.colonyShipBuffer,
    needsExpansion ? config.military.minColonyShips : 0
  );
  const warColonyCap = isAtWar ? config.military.warColonyShipCap : 0;
  const effectiveNeeded = isAtWar ? Math.min(neededColonyShips, warColonyCap) : neededColonyShips;
  if (needsExpansion && effectiveNeeded > 0 && totalColonyCapacity < effectiveNeeded) {
    const colonyDesign = colonyShipDesigns[0];
    if (colonyDesign && totalColonyCapacity < effectiveNeeded) {
      for (const starId of ownedStarIds) {
        if (totalColonyCapacity >= effectiveNeeded) break;
        if ((buildAtStar.get(starId) ?? 0) >= maxQueueItems) continue;
        actions.push({
          type: 'buildShip',
          starId,
          designId: colonyDesign.id,
        });
        buildAtStar.set(starId, (buildAtStar.get(starId) ?? 0) + 1);
        totalColonyCapacity++;
      }
    }
  }

  // If industry isn't maxed on all planets, stop here — only colony
  // bases and colony ships were built above. Warships, troop transports,
  // colonist transports, and scouts all wait until industry is maxed.
  if (!industryMaxed) {
    return actions;
  }

  // ── Offensive builds: warships and troop transports ──
  // Build as soon as opponents are detected (!isExpansionPhase) or when the AI
  // sees an opponent with less military than itself, even if colonization is
  // still ongoing. Warships protect the growing empire and clear systems for
  // invasion. Troop transports occupy planets.
  const offensiveOpponentIds = getOffensiveOpponentIds(state, config);
  const hostileDetected = state.detectedEnemyShips.filter(
    (s) => !isTreatyBlockingAttack(state, s.owner_id, config)
  );
  const hostileSpotted = state.spottedEnemyShips.filter(
    (s) => !isTreatyBlockingAttack(state, s.owner_id, config)
  );
  const hostileContact = hostileDetected.length + hostileSpotted.length > 0;
  const postExpansion = hostileContact || offensiveOpponentIds.size > 0;
  const troopTransportDesign = availableDesigns.find((d) =>
    d.components.some((c) => c === 'troop_pod')
  );
  const invasionTargets = getInvasionTargets(state, config);

  const queueTransports = (needed: number) => {
    if (!troopTransportDesign) return;
    let activeTroopShips = state.ships.filter(
      (s) =>
        (s.design as { components: string[] } | undefined)?.components.includes('troop_pod') &&
        s.location_type !== 'transit' &&
        (s.troops == null || s.troops > 0)
    ).length;

    for (const starId of ownedStarIds) {
      if (activeTroopShips >= needed) break;
      if ((buildAtStar.get(starId) ?? 0) >= maxQueueItems) continue;
      actions.push({
        type: 'buildShip',
        starId,
        designId: troopTransportDesign.id,
      });
      buildAtStar.set(starId, (buildAtStar.get(starId) ?? 0) + 1);
      activeTroopShips++;
    }
  };

  if (postExpansion && troopTransportDesign) {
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
    }
  }

  if (postExpansion) {
    const warDesign = warDesigns[0];
    if (warDesign) {
      let activeWarships = state.ships.filter(
        (s) =>
          (s.design as { components: string[] } | undefined)?.components.some((c: string) =>
            c.includes('weapon')
          ) && s.location_type !== 'transit'
      ).length;

      let queuedWarships = 0;
      for (const [, queue] of Object.entries(state.shipBuildQueues)) {
        for (const item of queue) {
          if (item.design_id === warDesign.id) queuedWarships++;
        }
      }

      const enemyCount = hostileDetected.length + hostileSpotted.length;
      const enemyTarget =
        config.military.militaryRatioToOpponent > 0
          ? Math.ceil(estimateVisibleEnemyMilitary(state) * config.military.militaryRatioToOpponent)
          : Math.max(2, enemyCount);
      const warMultiplier = isAtWar ? config.military.warWarshipMultiplier : 1;
      const neededWarships = Math.max(
        config.military.minWarships,
        Math.ceil((enemyTarget + config.military.warshipBuffer) * warMultiplier)
      );
      let totalWarCapacity = activeWarships + queuedWarships;

      if (totalWarCapacity < neededWarships) {
        for (const starId of ownedStarIds) {
          if (totalWarCapacity >= neededWarships) break;
          if ((buildAtStar.get(starId) ?? 0) >= maxQueueItems) continue;
          actions.push({
            type: 'buildShip',
            starId,
            designId: warDesign.id,
          });
          buildAtStar.set(starId, (buildAtStar.get(starId) ?? 0) + 1);
          totalWarCapacity++;
        }
      }
    }
  }

  // If colonization or expansion needs exist, skip remaining civilian builds
  if (needsExpansion) {
    return actions;
  }

  // ── Colonist transports for low-pop home planets ──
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

  // ── Scouts: build early game if few scouts exist and unexplored stars reachable ──
  const exploredStarIds = getExploredStarIds(state);

  const unexploredReachable = state.stars.filter(
    (s) => !exploredStarIds.has(s.id) && reachableStarIds.has(s.id)
  );

  if (unexploredReachable.length > 0 && turn < config.military.scoutTurnLimit) {
    const scoutDesign = scoutDesigns.find((d) => !d.components.some((c) => c.includes('weapon')));
    const activeScouts = state.ships.filter(
      (s) =>
        (s.design as { components: string[] } | undefined)?.components.includes('ftl_drive') &&
        !(s.design as { components: string[] } | undefined)?.components.some((c) =>
          c.includes('weapon')
        ) &&
        s.location_type !== 'transit'
    ).length;

    if (scoutDesign && activeScouts < config.military.maxScouts) {
      for (const starId of ownedStarIds) {
        if ((buildAtStar.get(starId) ?? 0) >= maxQueueItems) continue;
        actions.push({
          type: 'buildShip',
          starId,
          designId: scoutDesign.id,
        });
        buildAtStar.set(starId, (buildAtStar.get(starId) ?? 0) + 1);
        break;
      }
    }
  }

  return actions;
}
