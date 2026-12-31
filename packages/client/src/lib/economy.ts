import type {
  PlanetWithStats,
  Player,
  PlanetSpecialBonus,
  ApiResearchState,
  SliderKey,
  Ship,
  ShipHullSize,
  ShipComponent,
  ShipBuildQueueItem,
  ShipDesign,
  Star,
} from '@mooo/shared';
import {
  isEnvironmentColonizable,
  computeTechBonuses,
  computeTotalCreditGeneration,
  computeTotalUpkeep,
  computeShipUpkeep,
  computeShipUpkeepFactor,
  computeShipCost,
  computeCreditsNeededForQueueItem,
  SHIP_UPKEEP_CONFIG,
  computeEmergencyFunding,
  computeStarShipOutputs,
  computePpBreakdown,
  applyShipRepairs,
  calculateResearchOutput,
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

/** Compute net credits per turn (income - upkeep). */
export function computeCreditsIncomePerTurn(
  currentPlayerData: Player | null,
  ownedPlanets: PlanetWithStats[],
  allPlanets: PlanetWithStats[],
  ownShips: Ship[],
  planetSpecials: PlanetSpecialBonus[],
  hullSizes: ShipHullSize[],
  shipComponents: ShipComponent[],
  researchState: ApiResearchState
): number {
  if (!currentPlayerData) return 0;
  const studiedTechs = researchState.visibleTechs.filter((t) =>
    researchState.researchedTechIds.includes(t.id)
  );
  const techBonuses = computeTechBonuses(studiedTechs);
  const creditIncome = computeTotalCreditGeneration(
    ownedPlanets,
    currentPlayerData,
    planetSpecials,
    techBonuses
  );
  const ownedPlanetIds = new Set(ownedPlanets.map((p) => p.id));
  const ownedStarIds = new Set(ownedPlanets.map((p) => p.star_id));
  const opponentStarIds = new Set(
    allPlanets
      .filter((p) => p.owner_id !== null && p.owner_id !== currentPlayerData.id)
      .map((p) => p.star_id)
  );
  const upkeep = computeTotalUpkeep(
    ownShips.map((s) => ({ ...s, design: s.design })),
    ownedPlanetIds,
    ownedStarIds,
    opponentStarIds,
    hullSizes,
    shipComponents
  );
  return creditIncome - upkeep;
}

/** Compute trade goods income from ship build queues across owned stars. */
export function computeTradeGoodsIncome(
  currentPlayerData: Player | null,
  ownedPlanets: PlanetWithStats[],
  ownShips: Ship[],
  shipBuildQueues: Record<string, ShipBuildQueueItem[]>,
  planetSpecials: PlanetSpecialBonus[],
  hullSizes: ShipHullSize[],
  shipComponents: ShipComponent[],
  researchState: ApiResearchState,
  emergencyFundingPpByStar: Map<number, number>
): number {
  return computeTradeGoodsBreakdown(
    currentPlayerData,
    ownedPlanets,
    ownShips,
    shipBuildQueues,
    planetSpecials,
    hullSizes,
    shipComponents,
    techBonusesFromResearch(researchState),
    emergencyFundingPpByStar
  ).reduce((sum, row) => sum + row.credits, 0);
}

function techBonusesFromResearch(researchState: ApiResearchState): Record<string, number> {
  const studiedTechs = researchState.visibleTechs.filter((t) =>
    researchState.researchedTechIds.includes(t.id)
  );
  return computeTechBonuses(studiedTechs);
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

/** Compute per-star PP consumed by emergency funding. */
export function computeEmergencyFundingPpByStarMap(
  currentPlayerData: Player | null,
  creditsIncomePerTurn: number,
  ownedPlanets: PlanetWithStats[],
  planetSpecials: PlanetSpecialBonus[],
  researchState: ApiResearchState
): Map<number, number> {
  return computeEmergencyFundingDetails(
    currentPlayerData,
    creditsIncomePerTurn,
    ownedPlanets,
    planetSpecials,
    techBonusesFromResearch(researchState)
  ).starPpConsumed;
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

export interface LiveResearchBreakdown {
  base: number;
  joint: number;
  total: number;
}

/** Compute live research output incorporating local slider overrides. */
export function computeLiveResearchBreakdown(
  currentPlayerData: Player | null,
  ownedPlanets: PlanetWithStats[],
  livePlanetSliders: Record<number, Record<SliderKey, number>>,
  planetSpecials: PlanetSpecialBonus[],
  researchState: ApiResearchState
): LiveResearchBreakdown {
  if (!currentPlayerData) return { base: 0, joint: 0, total: 0 };
  const studiedTechs = researchState.visibleTechs.filter((t) =>
    researchState.researchedTechIds.includes(t.id)
  );
  const techBonuses = computeTechBonuses(studiedTechs);
  const researchMultiplier = techBonuses['research'] ?? 1;
  const factors = researchState.jointResearchFactorsByPlanet ?? {};
  let rawBase = 0;
  let rawJoint = 0;
  for (const planet of ownedPlanets) {
    const overrides = livePlanetSliders[planet.id];
    const effective = overrides
      ? { ...planet, researchResources: overrides.researchResources }
      : planet;
    const output = calculateResearchOutput(
      effective,
      currentPlayerData,
      planetSpecials,
      techBonuses
    );
    rawBase += output;
    rawJoint += output * (factors[String(planet.id)] ?? 0);
  }
  const base = rawBase * researchMultiplier;
  const joint = rawJoint * researchMultiplier;
  return { base, joint, total: base + joint };
}

export function computeLiveResearchPerTurn(
  currentPlayerData: Player | null,
  ownedPlanets: PlanetWithStats[],
  livePlanetSliders: Record<number, Record<SliderKey, number>>,
  planetSpecials: PlanetSpecialBonus[],
  researchState: ApiResearchState
): number {
  return computeLiveResearchBreakdown(
    currentPlayerData,
    ownedPlanets,
    livePlanetSliders,
    planetSpecials,
    researchState
  ).total;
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

export { computeCreditsNeededForQueueItem };

export function computeQueueItemProgress(
  item: ShipBuildQueueItem,
  design: ShipDesign | undefined,
  hullSizes: ShipHullSize[],
  shipComponents: ShipComponent[]
): { progressPp: number; totalPp: number } {
  const totalPp =
    item.total_cost ??
    (design ? computeShipCost(design.hull_size, design.components, hullSizes, shipComponents) : 0);
  const ppFromCredits = (item.credits_allocated ?? 0) * SHIP_UPKEEP_CONFIG.CREDIT_TO_PP_RATIO;
  const progressPp = item.production_points_invested + ppFromCredits;
  return { progressPp, totalPp };
}

export function computeStarBuildQueueETA(
  starBuildQueue: ShipBuildQueueItem[],
  shipPp: number,
  designsById: Map<number, ShipDesign>,
  hullSizes: ShipHullSize[],
  shipComponents: ShipComponent[]
): number[] {
  if (starBuildQueue.length === 0) return [];
  const shipQueue = starBuildQueue.filter((item) => !item.is_trade_goods && !item.is_repeat);
  if (shipQueue.length === 0) return starBuildQueue.map(() => Infinity);
  if (!shipPp || shipPp <= 0) return starBuildQueue.map(() => Infinity);

  const shipEtas: number[] = [];
  let turn = 0;
  let pointsLeft = 0;
  for (const item of shipQueue) {
    const design = item.design ?? designsById.get(item.design_id);
    const totalCost =
      item.total_cost ??
      (design
        ? computeShipCost(design.hull_size, design.components, hullSizes, shipComponents)
        : 0);
    const ppFromCredits = (item.credits_allocated ?? 0) * SHIP_UPKEEP_CONFIG.CREDIT_TO_PP_RATIO;
    let remaining = Math.max(0, totalCost - item.production_points_invested - ppFromCredits);
    remaining = Math.max(0, remaining - pointsLeft);
    if (remaining === 0) {
      pointsLeft = pointsLeft - (totalCost - item.production_points_invested - ppFromCredits);
      shipEtas.push(turn);
    } else {
      const additionalTurns = Math.ceil(remaining / shipPp);
      turn += additionalTurns;
      const usedInFinalTurn = remaining % shipPp || shipPp;
      pointsLeft = shipPp - usedInFinalTurn;
      shipEtas.push(turn);
    }
  }

  const result: number[] = [];
  let shipIdx = 0;
  let blocked = false;
  for (const item of starBuildQueue) {
    if (item.is_trade_goods || item.is_repeat) {
      blocked = true;
      result.push(Infinity);
    } else if (blocked) {
      result.push(Infinity);
    } else {
      result.push(shipEtas[shipIdx] ?? Infinity);
      shipIdx++;
    }
  }
  return result;
}
