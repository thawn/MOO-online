import {
  designIsInterstellarTroopShip,
  designIsRegularTroopTransport,
  designTroopCapacity,
} from '@mooo/shared';
import type { ShipDesign } from '@mooo/shared';
import type { AiGameState, BuildShipAction } from '../types.js';
import type { AiPlanningContext } from '../planningContext.js';
import {
  getBuildQueueForStar,
  getHomeworldStarId,
  isArmedDesign as designIsArmed,
} from '../stateView.js';
import {
  countQueuedWarships,
  estimateOwnOffensiveFleetPower,
  getDesiredWarshipCount,
} from '../military.js';
import { hasHostileContact, isUnderAttack } from '../treaties.js';
import { DEFAULT_AI_CONFIG, type AiConfig } from '../config.js';
import { isScoutDesign, isTroopTransportDesign } from '../helpers.js';
import {
  getReachableAttractiveColonyTargets,
  getReachableUnexploredStars,
  isInitialExpansionComplete,
} from '../expansion.js';
import {
  getApprovedInvasionCampaigns,
  getColonizablePlanetsAtStar,
  getColonizableTargets,
} from './targets.js';
import { getCampaignTransportStatus } from '../attackCampaignExecution.js';
import { resolvePlanningContext } from '../planningContext.js';
import {
  designUsesOnlyWeapon,
  getBestAvailableWeapon,
  getDesignWeaponStrength,
} from './designs.js';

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

type BuildInput = AiGameState | AiPlanningContext;

/**
 * Determine ship build actions based on expansion phase.
 */
export function getBuildActions(
  input: BuildInput,
  config: AiConfig = DEFAULT_AI_CONFIG
): BuildShipAction[] {
  const context = resolvePlanningContext(input, config);
  const state = context.state;
  const inventory = context.inventory;
  const actions: BuildShipAction[] = [];
  const ownedStarIds = context.ownedStarIds;
  const homeworldStarId = getHomeworldStarId(state);
  const reachableStarIds = context.reachableStarIds;

  const isAtWar = state.warState === 'war';
  const hostileContact = hasHostileContact(context, config);
  const underAttack = isUnderAttack(context);
  const expansionComplete = isInitialExpansionComplete(context, config);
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
  const scoutDesigns = availableDesigns.filter((d) => isScoutDesign(d, state.shipComponents));
  const bestWeapon = getBestAvailableWeapon(state);
  const warDesignsOnly = availableDesigns
    .filter(
      (d) =>
        isWarshipDesign(d, state.shipComponents) &&
        designUsesOnlyWeapon(context, d, bestWeapon.name)
    )
    .sort((a, b) => {
      const aStrength = getDesignWeaponStrength(context, a);
      const bStrength = getDesignWeaponStrength(context, b);
      return (
        bStrength.bestAttack - aStrength.bestAttack ||
        bStrength.totalAttack - aStrength.totalAttack ||
        bStrength.weaponCount - aStrength.weaponCount ||
        a.id - b.id
      );
    });
  const warDesign = warDesignsOnly[0];
  const transportDesigns = availableDesigns.filter((d) =>
    d.components.some((c) => c === 'colony_pod')
  );
  const troopTransportDesign = availableDesigns.find((d) => isTroopTransportDesign(d));
  const interstellarTroopDesign = availableDesigns.find((d) => designIsInterstellarTroopShip(d));
  const regularTroopDesign = availableDesigns.find((d) => designIsRegularTroopTransport(d));
  const troopDesignIds = new Set(
    availableDesigns.filter((d) => isTroopTransportDesign(d)).map((d) => d.id)
  );
  const colonyBaseDesign = availableDesigns.find(
    (d) =>
      d.components.some((c) => c === 'colony_base') && !d.components.some((c) => c === 'ftl_drive')
  );
  const colonyShipDesignIds = new Set(colonyShipDesigns.map((d) => d.id));
  const transportDesignIds = new Set(transportDesigns.map((d) => d.id));
  const scoutDesignIds = new Set(scoutDesigns.map((d) => d.id));

  const maxQueueItems = config.military.maxQueueItems;
  const buildAtStar = new Map<number, number>();
  for (const starId of ownedStarIds) {
    buildAtStar.set(starId, getBuildQueueForStar(state, starId).length);
  }

  const emitBuild = (starId: number, designId: number): boolean => {
    if ((buildAtStar.get(starId) ?? 0) >= maxQueueItems) return false;
    const action: BuildShipAction = { type: 'buildShip', starId, designId };
    actions.push(action);
    buildAtStar.set(starId, (buildAtStar.get(starId) ?? 0) + 1);
    inventory.recordBuild(action);
    return true;
  };

  const colonizableTargets = getColonizableTargets(context, config);
  const attractiveTargets = getReachableAttractiveColonyTargets(context, config);
  const colonizableAtOwnedStars = [...ownedStarIds].reduce((sum: number, sid: number) => {
    return sum + getColonizablePlanetsAtStar(context, sid).length;
  }, 0);
  const externalUncolonized = colonizableTargets.filter(
    (t) => reachableStarIds.has(t.starId) && !ownedStarIds.has(t.starId)
  ).length;
  const needsExpansion = externalUncolonized > 0 || colonizableAtOwnedStars > 0;

  const activeColonyBaseAtStar = (starId: number): number => {
    return inventory.countActive(
      (ship, shipStarId) =>
        shipStarId === starId &&
        !!ship.design?.components.includes('colony_base') &&
        !ship.design.components.includes('ftl_drive')
    );
  };

  const queueColonyBases = (attractiveOnly: boolean) => {
    if (!colonyBaseDesign) return;
    const attractiveByStar = new Map<number, number>();
    for (const target of attractiveTargets) {
      attractiveByStar.set(target.starId, (attractiveByStar.get(target.starId) ?? 0) + 1);
    }

    for (const ownedStarId of ownedStarIds) {
      const targetBasesAtStar = attractiveOnly
        ? (attractiveByStar.get(ownedStarId) ?? 0)
        : getColonizablePlanetsAtStar(context, ownedStarId).length;
      if (targetBasesAtStar === 0) continue;

      const queuedAtStar = inventory.countQueued(
        (item, starId) => starId === ownedStarId && item.design_id === colonyBaseDesign.id
      );
      const emittedAtStar = inventory.countEmitted(colonyBaseDesign.id, ownedStarId);
      const capacityAtStar = activeColonyBaseAtStar(ownedStarId) + queuedAtStar + emittedAtStar;
      const toBuild = targetBasesAtStar - capacityAtStar;

      for (let i = 0; i < toBuild; i++) {
        if (!emitBuild(ownedStarId, colonyBaseDesign.id)) break;
      }
    }
  };

  const queueColonyShips = (attractiveOnly: boolean) => {
    const colonyDesign = colonyShipDesigns[0];
    if (!colonyDesign) return;

    const activeColonyShips = inventory.countActive(
      (ship) =>
        ship.owner_id === state.player.id &&
        !!ship.design?.components.includes('colony_base') &&
        !!ship.design.components.includes('ftl_drive')
    );
    const queuedColonyShips = inventory.countQueued((item) =>
      colonyShipDesignIds.has(item.design_id)
    );
    const emittedColonyShips = inventory.countEmitted(colonyShipDesignIds);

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
    let totalColonyCapacity = activeColonyShips + queuedColonyShips + emittedColonyShips;

    for (const starId of ownedStarIds) {
      while (totalColonyCapacity < effectiveNeeded) {
        if (!emitBuild(starId, colonyDesign.id)) break;
        totalColonyCapacity++;
      }
      if (totalColonyCapacity >= effectiveNeeded) break;
    }
  };

  const queueScouts = () => {
    const unexploredReachable = getReachableUnexploredStars(context);
    if (unexploredReachable.length === 0) return;
    const scoutDesign = scoutDesigns[0];
    if (!scoutDesign) return;

    const activeScouts = inventory.countAllShips(
      (ship) =>
        ship.owner_id === state.player.id &&
        isScoutDesign(ship.design as { components: string[] } | undefined, state.shipComponents)
    );
    const queuedScouts = inventory.countQueued((item) => scoutDesignIds.has(item.design_id));
    const emittedScouts = inventory.countEmitted(scoutDesignIds);

    let totalScouts = activeScouts + queuedScouts + emittedScouts;
    for (const starId of ownedStarIds) {
      while (totalScouts < config.military.maxScouts) {
        if (!emitBuild(starId, scoutDesign.id)) break;
        totalScouts++;
      }
      if (totalScouts >= config.military.maxScouts) break;
    }
  };

  const countTroopCapacity = () => {
    const activeTroopShips = inventory.countAllShips(
      (s) =>
        s.owner_id === state.player.id &&
        isTroopTransportDesign(s.design as { components: string[] } | undefined) &&
        (s.troops == null || s.troops > 0)
    );
    const queuedTroopShips = inventory.countQueued((item) => troopDesignIds.has(item.design_id));
    const emittedTroopShips = inventory.countEmitted(troopDesignIds);
    return activeTroopShips + queuedTroopShips + emittedTroopShips;
  };

  const queueWarships = () => {
    if (!warDesign) return;

    const activeWarships = estimateOwnOffensiveFleetPower(context);
    const queuedWarships = countQueuedWarships(context);
    const emittedWarships = inventory.countEmitted(warDesign.id);
    const desiredWarships = getDesiredWarshipCount(context, config);
    let totalWarCapacity = activeWarships + queuedWarships + emittedWarships;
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
        if (!emitBuild(starId, warDesign.id)) break;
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
        if (!emitBuild(starId, troopTransportDesign.id)) break;
        totalTroopCapacity++;
      }
      if (totalTroopCapacity >= needed) break;
    }
  };

  const queueDesignAt = (
    design: ShipDesign | undefined,
    neededShips: number,
    preferredStars: number[] = []
  ) => {
    if (!design || neededShips <= 0) return;
    let built = 0;
    const stars = [...new Set([...preferredStars, ...ownedStarIds])];
    for (const starId of stars) {
      while (built < neededShips) {
        if (!emitBuild(starId, design.id)) break;
        built++;
      }
      if (built >= neededShips) break;
    }
  };

  const queuePreMilitaryExpansion = () => {
    queueColonyBases(true);
    queueScouts();
    queueColonyShips(true);
  };

  const queuePostMilitaryExpansion = () => {
    queueScouts();
    queueColonyBases(false);
    queueColonyShips(false);
  };

  if (!expansionComplete) {
    queuePreMilitaryExpansion();
  }

  if (industryGateBlocksMilitary) {
    return actions;
  }

  if (offenseUnlocked) {
    const activeNeeds = context.activeCampaignNeeds;
    if (activeNeeds.length > 0) {
      const status = getCampaignTransportStatus(context, activeNeeds);
      if (status.neededFtlHulls > 0 && status.ftlDesign) {
        const capacity = Math.max(1, designTroopCapacity(status.ftlDesign, state.shipComponents));
        queueDesignAt(status.ftlDesign, Math.ceil(status.neededFtlHulls / capacity));
      }
      if (status.neededRegularDonors > 0 && status.regularDesign) {
        const capacity = Math.max(
          1,
          designTroopCapacity(status.regularDesign, state.shipComponents)
        );
        queueDesignAt(
          status.regularDesign,
          Math.ceil(status.neededRegularDonors / capacity),
          status.reloadStarIds
        );
      }
    }
    queueWarships();
    if (activeNeeds.length === 0 && troopTransportDesign) {
      const approvedCampaigns = getApprovedInvasionCampaigns(context, config);
      const requiredTransports = approvedCampaigns.reduce(
        (sum, campaign) => sum + campaign.requiredTransports,
        0
      );
      if (requiredTransports > 0) {
        const crossSystem = approvedCampaigns.some((campaign) =>
          campaign.planets.some((planet) => !ownedStarIds.has(planet.starId))
        );
        const design = crossSystem
          ? (interstellarTroopDesign ?? troopTransportDesign)
          : (regularTroopDesign ?? troopTransportDesign);
        const capacity = Math.max(1, designTroopCapacity(design, state.shipComponents));
        queueDesignAt(design, Math.ceil(requiredTransports / capacity));
      } else if (expansionComplete) {
        queueTransports(config.military.minTroopShips);
      }
    }
  }

  if (offenseUnlocked) {
    queuePostMilitaryExpansion();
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
      const activeTransports = inventory.countActive(
        (ship) =>
          ship.owner_id === state.player.id &&
          ship.design?.id != null &&
          transportDesignIds.has(ship.design.id)
      );
      const inboundTransports = inventory.countInbound(
        (ship, destStarId) =>
          ship.owner_id === state.player.id &&
          ship.design?.id != null &&
          transportDesignIds.has(ship.design.id) &&
          destStarId === homeworldStarId
      );
      const queuedTransports = inventory.countQueued((item) =>
        transportDesignIds.has(item.design_id)
      );
      const emittedTransports = inventory.countEmitted(transportDesignIds);
      const toBuild = Math.max(
        0,
        lowPopHomePlanets.length -
          activeTransports -
          inboundTransports -
          queuedTransports -
          emittedTransports
      );
      for (let i = 0; i < toBuild; i++) {
        if (!emitBuild(homeworldStarId, transportDesign.id)) {
          const nextStar = [...ownedStarIds].find(
            (sid) => (buildAtStar.get(sid) ?? 0) < maxQueueItems
          );
          if (!nextStar) break;
          emitBuild(nextStar, transportDesign.id);
        }
      }
    }
  }

  return actions;
}

function isWarshipDesign(
  design: { components: string[] } | undefined,
  componentConfigs?: readonly import('@mooo/shared').ShipComponent[]
): boolean {
  if (!design) return false;
  return designIsArmed(design, componentConfigs);
}
