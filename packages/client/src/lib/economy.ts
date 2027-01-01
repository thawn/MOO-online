import type {
  PlanetWithStats,
  Player,
  PlanetSpecialBonus,
  Ship,
  ShipHullSize,
  ShipComponent,
  ShipBuildQueueItem,
  Star,
} from '@mooo/shared';
import {
  isEnvironmentColonizable,
  computeShipUpkeep,
  computeShipUpkeepFactor,
  computeEmergencyFunding,
  computeStarShipOutputs,
  computePpBreakdown,
  applyShipRepairs,
} from '@mooo/shared';

/** Check if planet environment is colonizable by the current player. */
export function computeIsColonizable(
  selectedPlanet: PlanetWithStats | null,
  currentPlayerData: Player | null
): boolean {
  return selectedPlanet !== null && currentPlayerData !== null
    ? isEnvironmentColonizable(selectedPlanet.environment, currentPlayerData)
    : false;
}

export interface EmergencyFundingDetails {
  creditsGenerated: number;
  starPpConsumed: Map<number, number>;
}

/** Compute emergency funding credits and per-star PP consumption. */
export function computeEmergencyFundingDetails(
  currentPlayerData: Player | null,
  creditsIncomePerTurn: number,
  ownedPlanets: PlanetWithStats[],
  planetSpecials: PlanetSpecialBonus[],
  techBonuses: Record<string, number>
): EmergencyFundingDetails {
  const empty = { creditsGenerated: 0, starPpConsumed: new Map<number, number>() };
  if (!currentPlayerData) return empty;
  const postNetBalance = (currentPlayerData.credits ?? 0) + creditsIncomePerTurn;
  if (postNetBalance >= 0) return empty;
  const planetsByStar = new Map<number, PlanetWithStats[]>();
  for (const p of ownedPlanets) {
    const group = planetsByStar.get(p.star_id) ?? [];
    group.push(p);
    planetsByStar.set(p.star_id, group);
  }
  const starOutputs = computeStarShipOutputs(
    planetsByStar,
    currentPlayerData,
    techBonuses,
    planetSpecials
  );
  return computeEmergencyFunding(-postNetBalance, starOutputs);
}

export interface TradeGoodsStarBreakdown {
  starId: number;
  pp: number;
  credits: number;
}

/** Compute per-star trade goods PP and credit output. */
export function computeTradeGoodsBreakdown(
  currentPlayerData: Player | null,
  ownedPlanets: PlanetWithStats[],
  ownShips: Ship[],
  shipBuildQueues: Record<string, ShipBuildQueueItem[]>,
  planetSpecials: PlanetSpecialBonus[],
  hullSizes: ShipHullSize[],
  shipComponents: ShipComponent[],
  techBonuses: Record<string, number>,
  emergencyFundingPpByStar: Map<number, number>
): TradeGoodsStarBreakdown[] {
  if (!currentPlayerData) return [];
  const ownedStarIds = new Set(ownedPlanets.map((p) => p.star_id));
  const planetsById = new Map(ownedPlanets.map((p) => [p.id, p]));

  const planetsByStar = new Map<number, PlanetWithStats[]>();
  for (const p of ownedPlanets) {
    const group = planetsByStar.get(p.star_id) ?? [];
    group.push(p);
    planetsByStar.set(p.star_id, group);
  }
  const starOutputs = computeStarShipOutputs(
    planetsByStar,
    currentPlayerData,
    techBonuses,
    planetSpecials
  );
  const starOutputMap = new Map(starOutputs.map((s) => [s.starId, s.pp]));

  const damagedShipsByStar = new Map<number, Ship[]>();
  for (const s of ownShips) {
    if (s.hp >= s.max_hp || !s.design) continue;
    let starId: number | null = null;
    if (s.location_type === 'star') {
      starId = s.location_id;
    } else if (s.location_type === 'planet') {
      starId = planetsById.get(s.location_id)?.star_id ?? null;
    }
    if (starId !== null && ownedStarIds.has(starId)) {
      const group = damagedShipsByStar.get(starId) ?? [];
      group.push(s);
      damagedShipsByStar.set(starId, group);
    }
  }

  const result: TradeGoodsStarBreakdown[] = [];
  for (const { starId } of starOutputs) {
    const queueItems = shipBuildQueues[String(starId)] ?? [];
    const tgCount = queueItems.filter((item) => item.is_trade_goods).length;
    if (tgCount === 0) continue;
    const emergencyPp = emergencyFundingPpByStar.get(starId) ?? 0;
    const ppAfterEmergency = Math.max(0, (starOutputMap.get(starId) ?? 0) - emergencyPp);
    const damagedShips = damagedShipsByStar.get(starId) ?? [];
    const repairResult =
      damagedShips.length > 0
        ? applyShipRepairs(damagedShips, ppAfterEmergency, hullSizes, shipComponents)
        : { pointsUsed: 0 };
    const ppAfterRepair = Math.max(0, ppAfterEmergency - repairResult.pointsUsed);
    const breakdown = computePpBreakdown(ppAfterRepair, 0, tgCount);
    if (breakdown.tradeGoodsCredits > 0) {
      result.push({ starId, pp: ppAfterRepair, credits: breakdown.tradeGoodsCredits });
    }
  }
  return result;
}

export interface ShipUpkeepLocationContext {
  ownedPlanetIds: Set<number>;
  ownedStarIds: Set<number>;
  opponentStarIds: Set<number>;
  starsById: Map<number, Star>;
  planetsById: Map<number, PlanetWithStats>;
  hullSizes: ShipHullSize[];
  shipComponents: ShipComponent[];
}

export interface ShipUpkeepDetails {
  ship: Ship;
  upkeep: number;
  factor: number;
  reason: string;
  isOwnStar: boolean;
  isNeutralStar: boolean;
  isTransit: boolean;
  locationType: string;
  locationLabel: string;
}

/** Classify a ship's location and compute its upkeep using shared rules. */
export function computeShipUpkeepDetails(
  ship: Ship,
  ctx: ShipUpkeepLocationContext
): ShipUpkeepDetails {
  const isTransit = ship.location_type === 'transit';
  const isOwnStar =
    ship.location_type === 'planet'
      ? ctx.ownedPlanetIds.has(ship.location_id)
      : ship.location_type === 'star'
        ? ctx.ownedStarIds.has(ship.location_id)
        : false;
  const isNeutralStar =
    !isTransit && ship.location_type === 'star'
      ? !ctx.ownedStarIds.has(ship.location_id) && !ctx.opponentStarIds.has(ship.location_id)
      : !isTransit && ship.location_type === 'planet'
        ? !ctx.ownedPlanetIds.has(ship.location_id) &&
          !ctx.opponentStarIds.has(ctx.planetsById.get(ship.location_id)?.star_id ?? -1)
        : false;
  const upkeep = ship.design
    ? computeShipUpkeep(
        { ...ship, design: ship.design },
        isOwnStar,
        isNeutralStar,
        isTransit,
        ship.is_blockading,
        ctx.hullSizes,
        ctx.shipComponents
      )
    : 0;
  const { factor, reason } = computeShipUpkeepFactor(
    isOwnStar,
    isNeutralStar,
    isTransit,
    ship.is_blockading
  );
  let locationLabel = '?';
  if (isTransit) {
    const dest = ctx.starsById.get(ship.dest_star_id ?? 0);
    locationLabel = dest?.name ?? '?';
  } else if (ship.location_type === 'planet') {
    locationLabel = ctx.planetsById.get(ship.location_id)?.name ?? '?';
  } else {
    locationLabel = ctx.starsById.get(ship.location_id)?.name ?? '?';
  }
  return {
    ship,
    upkeep,
    factor,
    reason,
    isOwnStar,
    isNeutralStar,
    isTransit,
    locationType: ship.location_type,
    locationLabel,
  };
}
