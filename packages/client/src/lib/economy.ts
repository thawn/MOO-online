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
} from '@mooo/shared';
import {
  isEnvironmentColonizable,
  computeTechBonuses,
  computeTotalCreditGeneration,
  computeTotalUpkeep,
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
  if (!currentPlayerData) return 0;
  const studiedTechs = researchState.visibleTechs.filter((t) =>
    researchState.researchedTechIds.includes(t.id)
  );
  const techBonuses = computeTechBonuses(studiedTechs);
  const ownedStarIds = new Set(ownedPlanets.map((p) => p.star_id));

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

  // Damaged ships at owned stars
  const damagedShipsByStar = new Map<number, Ship[]>();
  for (const s of ownShips) {
    if (s.hp >= s.max_hp || !s.design) continue;
    let starId: number | null = null;
    if (s.location_type === 'star') {
      starId = s.location_id;
    } else if (s.location_type === 'planet') {
      const pl = ownedPlanets.find((p) => p.id === s.location_id);
      if (pl) starId = pl.star_id;
    }
    if (starId !== null && ownedStarIds.has(starId)) {
      const group = damagedShipsByStar.get(starId) ?? [];
      group.push(s);
      damagedShipsByStar.set(starId, group);
    }
  }

  let totalTradeGoodsCredits = 0;
  for (const { starId, pp: totalPp } of starOutputs) {
    const queueItems = shipBuildQueues[String(starId)] ?? [];
    const tgCount = queueItems.filter((item) => item.is_trade_goods).length;
    if (tgCount === 0) continue;

    const emergencyPp = emergencyFundingPpByStar.get(starId) ?? 0;
    const ppAfterEmergency = Math.max(0, totalPp - emergencyPp);

    const damagedShips = damagedShipsByStar.get(starId) ?? [];
    const repairResult =
      damagedShips.length > 0
        ? applyShipRepairs(damagedShips, ppAfterEmergency, hullSizes, shipComponents)
        : { pointsUsed: 0 };

    const ppAfterRepair = Math.max(0, ppAfterEmergency - repairResult.pointsUsed);
    const breakdown = computePpBreakdown(ppAfterRepair, 0, tgCount);
    totalTradeGoodsCredits += breakdown.tradeGoodsCredits;
  }

  return totalTradeGoodsCredits;
}

/** Compute per-star PP consumed by emergency funding. */
export function computeEmergencyFundingPpByStarMap(
  currentPlayerData: Player | null,
  creditsIncomePerTurn: number,
  ownedPlanets: PlanetWithStats[],
  planetSpecials: PlanetSpecialBonus[],
  researchState: ApiResearchState
): Map<number, number> {
  const ppConsumed = new Map<number, number>();
  if (!currentPlayerData) return ppConsumed;
  const postNetBalance = (currentPlayerData.credits ?? 0) + creditsIncomePerTurn;
  if (postNetBalance >= 0) return ppConsumed;
  const studiedTechs = researchState.visibleTechs.filter((t) =>
    researchState.researchedTechIds.includes(t.id)
  );
  const techBonuses = computeTechBonuses(studiedTechs);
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
  const result = computeEmergencyFunding(-postNetBalance, starOutputs);
  return result.starPpConsumed;
}

/** Compute live research output incorporating local slider overrides. */
export function computeLiveResearchPerTurn(
  currentPlayerData: Player | null,
  ownedPlanets: PlanetWithStats[],
  livePlanetSliders: Record<number, Record<SliderKey, number>>,
  planetSpecials: PlanetSpecialBonus[],
  researchState: ApiResearchState
): number {
  if (!currentPlayerData) return 0;
  const studiedTechs = researchState.visibleTechs.filter((t) =>
    researchState.researchedTechIds.includes(t.id)
  );
  const techBonuses = computeTechBonuses(studiedTechs);
  let total = 0;
  for (const planet of ownedPlanets) {
    const overrides = livePlanetSliders[planet.id];
    const effective = overrides
      ? { ...planet, researchResources: overrides.researchResources }
      : planet;
    total += calculateResearchOutput(effective, currentPlayerData, planetSpecials, techBonuses);
  }
  return total;
}
