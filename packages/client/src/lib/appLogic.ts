/**
 * Pure game-logic computations extracted from App.svelte.
 * These functions derive game state from store values without side effects.
 */
import type { PlanetWithStats, Ship, Star, Player, PlayerPublic, Fleet, TechCategory, ShipDesign, ShipComponent, HullSize, PlanetSpecial, ApiResearchState } from '@mooo/shared';
import type { WasteWarning, ShipMenuEntry, SliderKey } from '@mooo/shared';
import {
  designHasColonyBase,
  designColonyPodPop,
  designHasTroopPods,
  designHasFTL,
  computeFleetTroops,
  computeShipAttack,
  calculateResearchOutput,
  computeTechBonuses,
  starDistance,
  formatKpc,
  isEnvironmentColonizable,
  detectResourceWaste,
  applySliderChange,
  ensureSliderSum,
  estimateEtaTurns,
  buildShipMenuEntriesWithAll,
  computeReachableStars,
  isWithinInterceptRange,
  computeTotalCreditGeneration,
  computeTotalUpkeep,
  computeEmergencyFunding,
  computeStarShipOutputs,
} from '@mooo/shared';

/** Build a map of player id → name from current player + opponents. */
export function buildPlayerNameMap(player: Player, opponents: PlayerPublic[]): Record<number, string> {
  const map: Record<number, string> = { [player.id]: player.name };
  opponents.forEach((o) => { map[o.id] = o.name; });
  return map;
}

/** Compute the set of star IDs that have at least one explored or owned planet. */
export function computeExploredStarIds(ownedPlanets: PlanetWithStats[], exploredPlanets: PlanetWithStats[]): Set<number> {
  return new Set([...ownedPlanets, ...exploredPlanets].map((p) => p.star_id));
}

/** Compute sorted planets in a given star system. */
export function computeStarPlanets(selectedStar: number | null, ownedPlanets: PlanetWithStats[], exploredPlanets: PlanetWithStats[]): PlanetWithStats[] {
  if (selectedStar === null) return [];
  return [...ownedPlanets, ...exploredPlanets]
    .filter((p) => p.star_id === selectedStar)
    .sort((a, b) => a.id - b.id);
}

/** Compute the effective star for sidebar display: hovered dest in move mode, otherwise selected star. */
export function computeSidebarStar(movingShipId: number | null, hoverDestStar: number | null, selectedStar: number | null): number | null {
  return movingShipId != null ? (hoverDestStar ?? selectedStar) : selectedStar;
}

/** Compute set of star IDs owned by the current player. */
export function computeOwnedStarIds(ownedPlanets: PlanetWithStats[]): Set<number> {
  return new Set(ownedPlanets.map((p) => p.star_id));
}

/** Compute reachable star IDs from player territory. */
export function computeReachableStarIdsForPlayer(
  stars: Star[],
  ownedStarIds: Set<number>,
  maxShipRange: number,
  detectedShips: Ship[],
  currentPlayerId: number,
): Set<number> {
  if (!maxShipRange || !stars.length) return new Set<number>();
  const ownedArr = [...ownedStarIds];
  const excluded = new Set(
    ownedArr.filter((starId) =>
      detectedShips.some(
        (s) =>
          s.owner_id !== currentPlayerId &&
          s.location_type === 'star' &&
          s.location_id === starId &&
          s.is_blockading,
      ),
    ),
  );
  return computeReachableStars(stars, ownedArr, maxShipRange, excluded);
}

/** Compute formatted distance to nearest owned star system. */
export function computeNearestOwnedDistStr(
  selectedStarData: Star | null,
  ownedStarIds: Set<number>,
  stars: Star[],
  galaxyScale: number,
): string | null {
  if (selectedStarData === null) return null;
  if (ownedStarIds.has(selectedStarData.id)) return null;
  const ownedStars = stars.filter((s) => ownedStarIds.has(s.id));
  if (ownedStars.length === 0) return null;
  let minDist = Infinity;
  for (const star of ownedStars) {
    const d = starDistance(selectedStarData, star);
    if (d < minDist) minDist = d;
  }
  return minDist === Infinity ? null : formatKpc(minDist, galaxyScale);
}

/** Find the first own colony ship at the selected star (prefer non-FTL). */
export function computeColonyShipAtStar(
  selectedStar: number | null,
  ownedPlanets: PlanetWithStats[],
  exploredPlanets: PlanetWithStats[],
  ownShips: Ship[],
): Ship | null {
  if (selectedStar === null) return null;
  const allPlanets = [...ownedPlanets, ...exploredPlanets];
  const planetsById = new Map(allPlanets.map((p) => [p.id, p]));
  const candidates = ownShips.filter((s) => {
    if (!(s.location_type === 'star' || s.location_type === 'planet')) return false;
    const shipStarId = s.location_type === 'planet'
      ? planetsById.get(s.location_id)?.star_id ?? null
      : s.location_id;
    if (!s.design || !designHasColonyBase(s.design)) return false;
    return shipStarId === selectedStar;
  }).sort((a, b) => (designHasFTL(a.design!) ? 1 : 0) - (designHasFTL(b.design!) ? 1 : 0));
  return candidates[0] ?? null;
}

/** Check if planet environment is colonizable by the current player. */
export function computeIsColonizable(
  selectedPlanet: PlanetWithStats | null,
  currentPlayerData: Player | null,
): boolean {
  return selectedPlanet !== null && currentPlayerData !== null
    ? isEnvironmentColonizable(selectedPlanet.environment, currentPlayerData)
    : false;
}

/** Find colony pod ships at the selected star. */
export function computeColonyPodShipsAtStar(
  selectedStar: number | null,
  ownedPlanets: PlanetWithStats[],
  exploredPlanets: PlanetWithStats[],
  ownShips: Ship[],
  shipDesigns: ShipDesign[],
  shipComponents: ShipComponent[],
): Ship[] {
  if (selectedStar === null) return [];
  const allPlanets = [...ownedPlanets, ...exploredPlanets];
  const planetsById = new Map(allPlanets.map((p) => [p.id, p]));
  const designIds = new Map(shipDesigns.map((d) => [d.id, d]));
  return ownShips.filter((s) => {
    if (!(s.location_type === 'star' || s.location_type === 'planet')) return false;
    const shipStarId = s.location_type === 'planet'
      ? planetsById.get(s.location_id)?.star_id ?? null
      : s.location_id;
    if (shipStarId !== selectedStar) return false;
    const design = s.design ?? designIds.get(s.design_id);
    return !!design && designColonyPodPop(design, shipComponents) > 0;
  }).sort((a, b) => {
    const aDesign = a.design ?? designIds.get(a.design_id);
    const bDesign = b.design ?? designIds.get(b.design_id);
    return (aDesign && designHasFTL(aDesign) ? 1 : 0) - (bDesign && designHasFTL(bDesign) ? 1 : 0);
  });
}

/** Find troop pod ships at the selected star. */
export function computeTroopPodShipsAtStar(
  selectedStar: number | null,
  ownedPlanets: PlanetWithStats[],
  exploredPlanets: PlanetWithStats[],
  ownShips: Ship[],
  shipDesigns: ShipDesign[],
): Ship[] {
  if (selectedStar === null) return [];
  const allPlanets = [...ownedPlanets, ...exploredPlanets];
  const planetsById = new Map(allPlanets.map((p) => [p.id, p]));
  const designIds = new Map(shipDesigns.map((d) => [d.id, d]));
  return ownShips.filter((s) => {
    if (!(s.location_type === 'star' || s.location_type === 'planet')) return false;
    const shipStarId = s.location_type === 'planet'
      ? (s.star_id ?? planetsById.get(s.location_id)?.star_id)
      : s.location_id;
    if (shipStarId !== selectedStar) return false;
    const design = s.design ?? designIds.get(s.design_id);
    return !!design && designHasTroopPods(design);
  }).sort((a, b) => {
    const aDesign = a.design ?? designIds.get(a.design_id);
    const bDesign = b.design ?? designIds.get(b.design_id);
    return (aDesign && designHasFTL(aDesign) ? 1 : 0) - (bDesign && designHasFTL(bDesign) ? 1 : 0);
  });
}

/** Compute set of planet IDs whose star systems contain enemy combat ships. */
export function computeEnemyCombatPlanetIds(
  ownedPlanets: PlanetWithStats[],
  exploredPlanets: PlanetWithStats[],
  detectedShips: Ship[],
  shipComponents: ShipComponent[],
): Set<number> {
  const allPlanets = [...ownedPlanets, ...exploredPlanets];
  const result = new Set<number>();
  for (const s of detectedShips) {
    if (s.location_type === 'transit' || !s.design) continue;
    if (computeShipAttack(s.design.components, shipComponents) <= 0) continue;
    if (s.location_type === 'planet') {
      result.add(s.location_id);
    } else if (s.location_type === 'star') {
      for (const p of allPlanets) {
        if (p.star_id === s.location_id) result.add(p.id);
      }
    }
  }
  return result;
}

/** Compute net credits per turn (income - upkeep). */
export function computeCreditsIncomePerTurn(
  currentPlayerData: Player | null,
  ownedPlanets: PlanetWithStats[],
  ownShips: Ship[],
  planetSpecials: PlanetSpecial[],
  hullSizes: HullSize[],
  shipComponents: ShipComponent[],
  researchState: ApiResearchState,
): number {
  if (!currentPlayerData) return 0;
  const studiedTechs = researchState.visibleTechs.filter(
    (t) => researchState.researchedTechIds.includes(t.id),
  );
  const techBonuses = computeTechBonuses(studiedTechs);
  const creditIncome = computeTotalCreditGeneration(
    ownedPlanets,
    currentPlayerData,
    planetSpecials,
    techBonuses,
  );
  const ownedPlanetIds = new Set(ownedPlanets.map((p) => p.id));
  const ownedStarIds = new Set(ownedPlanets.map((p) => p.star_id));
  const upkeep = computeTotalUpkeep(
    ownShips.map((s) => ({ ...s, design: s.design })),
    ownedPlanetIds,
    ownedStarIds,
    hullSizes,
    shipComponents,
  );
  return creditIncome - upkeep;
}

/** Compute per-star PP consumed by emergency funding. */
export function computeEmergencyFundingPpByStarMap(
  currentPlayerData: Player | null,
  creditsIncomePerTurn: number,
  ownedPlanets: PlanetWithStats[],
  planetSpecials: PlanetSpecial[],
  researchState: ApiResearchState,
): Map<number, number> {
  const ppConsumed = new Map<number, number>();
  if (!currentPlayerData) return ppConsumed;
  const postNetBalance = (currentPlayerData.credits ?? 0) + creditsIncomePerTurn;
  if (postNetBalance >= 0) return ppConsumed;
  const studiedTechs = researchState.visibleTechs.filter(
    (t) => researchState.researchedTechIds.includes(t.id),
  );
  const techBonuses = computeTechBonuses(studiedTechs);
  const planetsByStar = new Map<number, PlanetWithStats[]>();
  for (const p of ownedPlanets) {
    const group = planetsByStar.get(p.star_id) ?? [];
    group.push(p);
    planetsByStar.set(p.star_id, group);
  }
  const starOutputs = computeStarShipOutputs(planetsByStar, currentPlayerData, techBonuses, planetSpecials);
  const result = computeEmergencyFunding(-postNetBalance, starOutputs);
  return result.starPpConsumed;
}

/** Compute live research output incorporating local slider overrides. */
export function computeLiveResearchPerTurn(
  currentPlayerData: Player | null,
  ownedPlanets: PlanetWithStats[],
  livePlanetSliders: Record<number, Record<SliderKey, number>>,
  planetSpecials: PlanetSpecial[],
  researchState: ApiResearchState,
): number {
  if (!currentPlayerData) return 0;
  const studiedTechs = researchState.visibleTechs.filter(
    (t) => researchState.researchedTechIds.includes(t.id),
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

/** Map player id -> empire color. */
export function computePlayerColors(
  currentPlayerData: Player | null,
  opponents: PlayerPublic[],
): Record<number, string> {
  const map: Record<number, string> = {};
  if (currentPlayerData) map[currentPlayerData.id] = currentPlayerData.color;
  for (const opp of opponents) map[opp.id] = opp.color;
  return map;
}

/** Compute enemy ships in transit that are within interception range. */
export function computeInterceptTargets(
  interceptingShipId: number | null,
  ownShips: Ship[],
  detectedShips: Ship[],
  fleets: Fleet[] | null,
  stars: Star[],
  currentPlayerId: number,
  detectionRange: number,
  shipDetectionRange: number,
): Ship[] {
  if (interceptingShipId == null) return [];
  const interceptor = ownShips.find((s) => s.id === interceptingShipId);
  if (!interceptor) return [];
  const ownShipIds = new Set(ownShips.map((s) => s.id));
  return detectedShips.filter((target) => {
    if (target.location_type !== 'transit') return false;
    if (ownShipIds.has(target.id)) return false;
    if (target.owner_id === currentPlayerId) return false;
    if (target.fleet_id != null && fleets?.some((f) => f.owner_id === currentPlayerId && f.id === target.fleet_id)) return false;
    if (!isWithinInterceptRange(interceptor, target, stars, detectionRange, shipDetectionRange)) return false;
    return true;
  });
}

/** Compute ship waste warnings map (star id → has waste). */
export function computeShipWasteMap(wasteWarnings: WasteWarning[]): Map<number, boolean> {
  return new Map(
    wasteWarnings
      .filter(w => w.starId != null && (w.type === 'ship-no-queue' || w.type === 'ship-excess'))
      .map(w => [w.starId!, true])
  );
}

/** Find the highlight slider key for a planet from waste warnings. */
export function getHighlightForPlanet(wasteWarnings: WasteWarning[], planetId: number): SliderKey | null {
  const warn = wasteWarnings.find((w) => w.planetId === planetId && w.sliderKey);
  return warn?.sliderKey ?? null;
}

/** Ensure the selected-species array matches the player count. Returns the corrected array. */
export function ensureSpeciesSelectionsLogic(
  speciesPool: string[],
  playerCount: number,
  current: string[],
): string[] {
  if (speciesPool.length === 0) return current;
  let next = current.slice();
  while (next.length < playerCount) {
    next = [...next, speciesPool[0]];
  }
  if (next.length > playerCount) {
    next = next.slice(0, playerCount);
  }
  next = next.map((name) => (speciesPool.includes(name) ? name : speciesPool[0]));
  return next;
}

export interface WasteDetectionParams {
  ownedPlanets: PlanetWithStats[];
  currentPlayerData: Player;
  planetSpecials: PlanetSpecial[];
  buildQueues: any;
  researchState: ApiResearchState;
  hullSizes: HullSize[];
  shipComponents: ShipComponent[];
  livePlanetSliders: Record<number, Record<SliderKey, number>>;
}

/** Detect resource waste warnings from current game state. */
export function detectWasteWarnings(params: WasteDetectionParams): WasteWarning[] {
  const { ownedPlanets, currentPlayerData, planetSpecials, buildQueues, researchState, hullSizes, shipComponents, livePlanetSliders } = params;
  const studiedTechs = researchState.visibleTechs.filter(
    (t) => researchState.researchedTechIds.includes(t.id),
  );
  const techBonusesR = computeTechBonuses(studiedTechs);
  const effectivePlanets = (planet: PlanetWithStats) =>
    livePlanetSliders[planet.id]
      ? { ...planet, ...livePlanetSliders[planet.id] }
      : planet;
  return detectResourceWaste({
    planets: ownedPlanets.map(effectivePlanets),
    player: currentPlayerData,
    planetSpecials,
    buildQueues,
    research: researchState,
    techBonuses: techBonusesR,
    hullSizes,
    shipComponents,
  });
}

export interface EcoFixResult {
  success: boolean;
  newSliders?: Record<SliderKey, number>;
}

/** Apply the eco slider fix for a single planet. Returns the new slider values. */
export function computeEcoFix(
  warning: WasteWarning,
  planet: PlanetWithStats,
  currentSliders: Record<SliderKey, number> | undefined,
): EcoFixResult {
  if (!warning.suggestedFixValue || warning.sliderKey !== 'ecoResources') return { success: false };
  const sliders = currentSliders
    ? { ...currentSliders }
    : {
        shipResources: planet.shipResources,
        defenseResources: planet.defenseResources,
        industryResources: planet.industryResources,
        ecoResources: planet.ecoResources,
        researchResources: planet.researchResources,
      };
  const focus = planet.focus as SliderKey;
  const fixed = applySliderChange(sliders, 'ecoResources', warning.suggestedFixValue, focus, new Set());
  try {
    ensureSliderSum(fixed);
  } catch {
    return { success: false };
  }
  return { success: true, newSliders: fixed };
}

/** Compute ETA for an enemy ship in transit. */
export function computeEnemyShipEta(
  ship: Ship,
  stars: Star[],
  opponents: PlayerPublic[],
  speciesFtlSpeeds: Record<string, number>,
): number | null {
  if (ship.location_type !== 'transit' || ship.dest_star_id == null) return null;
  const opponent = opponents.find((o) => o.id === ship.owner_id);
  const species = opponent?.species ?? '';
  const ftlSpeed = species ? (speciesFtlSpeeds[species] ?? 0) : 0;
  if (!ftlSpeed) return null;
  const originStar = stars.find((s) => s.id === ship.location_id);
  const destStar = stars.find((s) => s.id === ship.dest_star_id);
  if (!originStar || !destStar) return null;
  return estimateEtaTurns(ship, originStar, destStar, ftlSpeed);
}

/** Build ship menu entries and determine if single-move or picker needed. */
export function computeShipMenuEntries(
  ships: Ship[],
  fleets: Fleet[],
  shipDesigns: ShipDesign[],
  canMoveShipFn?: (s: Ship) => boolean,
): ShipMenuEntry[] {
  const designsById = new Map(shipDesigns.map((d) => [d.id, d]));
  for (const s of ships) {
    if (s.design && !designsById.has(s.design_id)) {
      designsById.set(s.design_id, s.design);
    }
  }
  const canMoveShip = canMoveShipFn ?? ((s: Ship): boolean => {
    const d = s.design ?? designsById.get(s.design_id);
    return !!d && designHasFTL(d);
  });
  return buildShipMenuEntriesWithAll(ships, fleets, canMoveShip);
}

/** Compute troop count for selected ships. */
export function computeSelectedTroopCountFn(
  planetId: number,
  invadeCounts: Record<number, number>,
  troopPodShipsNotOnSelectedPlanet: Ship[],
  shipComponents: ShipComponent[],
): number {
  const count = invadeCounts[planetId] ?? 1;
  const selected = troopPodShipsNotOnSelectedPlanet.slice(0, count);
  return computeFleetTroops(selected, shipComponents);
}
