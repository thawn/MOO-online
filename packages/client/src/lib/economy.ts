import type {
  PlanetWithStats,
  Player,
  PlanetSpecialBonus,
  ApiResearchState,
  SliderKey,
  Ship,
  ShipHullSize,
  ShipComponent,
} from '@mooo/shared';
import {
  isEnvironmentColonizable,
  computeTechBonuses,
  computeTotalCreditGeneration,
  computeTotalUpkeep,
  computeEmergencyFunding,
  computeStarShipOutputs,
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
