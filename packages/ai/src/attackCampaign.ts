import {
  computeDefaultTroopTransportValue,
  computeShipCost,
  DEFAULT_TROOP_ATTACK,
  estimateMinimumInvasionTroops,
  estimateSpaceBattleLosses,
  getTreatyBreakingPenalty,
  isIndependentAgreement,
  planetCompensationValue,
  projectPlanetDefenseAfterTurn,
  standingValueOfCredits,
  standingValueOfPp,
  treatyAllowsCombat,
} from '@mooo/shared';
import type { PlanetWithStats, Ship } from '@mooo/shared';
import { DEFAULT_AI_CONFIG, type AiConfig } from './config.js';
import { isArmedShip, resolveStateView, type AiStateView } from './stateView.js';
import type { AiDiplomaticState, AiGameState, AiOpponent } from './types.js';

export interface PlanetAssaultEstimate {
  planetId: number;
  starId: number;
  ownerId: number;
  gain: number;
  requiredTroops: number;
  attackerSurvivors: number;
  troopLosses: number;
  troopCostStanding: number;
  projectedDefenderTroops: number;
  projectedDefenderDefense: number;
}

export interface SystemAssaultEstimate {
  starId: number;
  ownerId: number;
  planetIds: number[];
  planets: PlanetAssaultEstimate[];
  gain: number;
  shipLossPp: number;
  shipLossStanding: number;
  troopLossStanding: number;
  totalCost: number;
  netValue: number;
  requiredTroopCapacity: number;
  requiredTransports: number;
}

export interface AttackCampaignOptions {
  /** Restrict evaluation to these planet IDs (fixed campaign targets). */
  targetPlanetIds?: Set<number>;
  /** When false, keep feasible systems even if gain does not exceed cost. */
  requireProfit?: boolean;
}

export interface AttackCampaign {
  opponentId: number;
  approved: boolean;
  systems: SystemAssaultEstimate[];
  planets: PlanetAssaultEstimate[];
  targetPlanetIds: number[];
  totalGain: number;
  shipLossPp: number;
  shipLossStanding: number;
  troopLossStanding: number;
  tradeLossStanding: number;
  tradeBreakPenalty: number;
  treatyBreakPenalty: number;
  warDeclarationPenalty: number;
  totalCost: number;
  netValue: number;
  requiredTroopCapacity: number;
  requiredTransports: number;
}

interface FixedCampaignCosts {
  tradeLossStanding: number;
  tradeBreakPenalty: number;
  treatyBreakPenalty: number;
  warDeclarationPenalty: number;
  total: number;
}

export function getCampaignCreditIncome(state: AiGameState): number {
  if (state.creditIncomePerTurn !== undefined) return Math.max(0, state.creditIncomePerTurn);
  let income = 0;
  for (const planet of Object.values(state.planets)) {
    if (planet.owner_id !== state.player.id) continue;
    income += (planet.stats?.current_gdp ?? 0) * (state.player.credits_per_gdp ?? 0);
  }
  return income;
}

function getTroopTransportValue(state: AiGameState): { perTroopPp: number; capacity: number } {
  const designs = state.defaultShipDesigns ?? state.shipDesigns;
  const value = computeDefaultTroopTransportValue(designs, state.hullSizes, state.shipComponents);
  return {
    perTroopPp: value?.perTroopPp ?? 0,
    capacity: Math.max(1, value?.troopCapacity ?? 1),
  };
}

function getDiplomaticState(state: AiGameState, opponentId: number): AiDiplomaticState | undefined {
  return state.diplomaticStates?.find((d) => d.opponentId === opponentId);
}

function computeFixedCampaignCosts(
  state: AiGameState,
  opponentId: number,
  income: number,
  config: AiConfig
): FixedCampaignCosts {
  const dip = getDiplomaticState(state, opponentId);
  const treaty = dip?.treaty;
  if (treaty === 'war') {
    return {
      tradeLossStanding: 0,
      tradeBreakPenalty: 0,
      treatyBreakPenalty: 0,
      warDeclarationPenalty: 0,
      total: 0,
    };
  }

  let treatyBreakPenalty = 0;
  if (treaty && !isIndependentAgreement(treaty) && !treatyAllowsCombat(treaty)) {
    treatyBreakPenalty = Math.abs(getTreatyBreakingPenalty(treaty));
  }

  let tradeBreakPenalty = 0;
  let tradeLossStanding = 0;
  if (dip?.tradeActive) {
    tradeBreakPenalty = Math.abs(getTreatyBreakingPenalty('trade'));
    const perTurn = state.tradeIncomeByOpponent?.[String(opponentId)] ?? 0;
    const lostCredits = perTurn * config.military.attackTradeHorizonTurns;
    tradeLossStanding = standingValueOfCredits(lostCredits, income);
  }

  // Matches the standing penalty applied by applyWarDeclaration for the
  // attacker when declaring war against this opponent.
  const warDeclarationPenalty = Math.max(0, Math.floor(((dip?.standing ?? 0) + 50) / 2));

  return {
    tradeLossStanding,
    tradeBreakPenalty,
    treatyBreakPenalty,
    warDeclarationPenalty,
    total: tradeLossStanding + tradeBreakPenalty + treatyBreakPenalty + warDeclarationPenalty,
  };
}

function shipAtStar(
  ship: Pick<Ship, 'location_type' | 'location_id'>,
  starId: number,
  planetsById: ReadonlyMap<number, PlanetWithStats>
): boolean {
  if (ship.location_type === 'star') return ship.location_id === starId;
  if (ship.location_type === 'planet') {
    return planetsById.get(ship.location_id)?.star_id === starId;
  }
  return false;
}

function defenderAttackValue(defender: AiOpponent | undefined): number {
  if (!defender) return DEFAULT_TROOP_ATTACK;
  return (
    (defender.troop_attack ?? DEFAULT_TROOP_ATTACK) * (defender.techBonuses?.['troop_attack'] ?? 1)
  );
}

function attackerAttackValue(state: AiGameState): number {
  return (
    (state.player.troop_attack ?? DEFAULT_TROOP_ATTACK) * (state.techBonuses?.['troop_attack'] ?? 1)
  );
}

function evaluateDiplomaticDefender(
  planet: PlanetWithStats,
  ownerId: number,
  state: AiGameState
): { troops: number; defense: number; troopAttack: number } {
  const defender = state.opponents[String(ownerId)];
  const star = state.stars.find((s) => s.id === planet.star_id) ?? null;
  if (!defender) {
    return {
      troops: planet.troops ?? 0,
      defense: planet.defense ?? 0,
      troopAttack: DEFAULT_TROOP_ATTACK,
    };
  }
  const projected = projectPlanetDefenseAfterTurn(
    planet,
    defender,
    state.planetSpecials ?? [],
    defender.techBonuses,
    star
  );
  return {
    troops: projected.troops,
    defense: projected.defense,
    troopAttack: defenderAttackValue(defender),
  };
}

export interface PlanetGroundRequirement {
  requiredTroops: number;
  attackerSurvivors: number;
  troopLosses: number;
  projectedDefenderTroops: number;
  projectedDefenderDefense: number;
}

/** Ground-troop requirement for a known enemy planet under current state. */
export function estimatePlanetGroundRequirement(
  state: AiGameState,
  planet: PlanetWithStats,
  ownerId: number
): PlanetGroundRequirement | null {
  const defender = evaluateDiplomaticDefender(planet, ownerId, state);
  const ground = estimateMinimumInvasionTroops(
    attackerAttackValue(state),
    defender.troops,
    defender.troopAttack,
    defender.defense
  );
  if (!ground.viable) return null;
  return {
    requiredTroops: ground.requiredTroops,
    attackerSurvivors: ground.attackerSurvivors,
    troopLosses: ground.troopLosses,
    projectedDefenderTroops: defender.troops,
    projectedDefenderDefense: defender.defense,
  };
}

type CampaignInput = AiGameState | AiStateView;

export type CampaignEvaluator = (
  opponentId: number,
  options?: AttackCampaignOptions
) => AttackCampaign;

function campaignCacheKey(opponentId: number, options: AttackCampaignOptions): string {
  const ids = options.targetPlanetIds ? [...options.targetPlanetIds].sort((a, b) => a - b) : null;
  return `${opponentId}|${options.requireProfit === false ? 'all' : 'profit'}|${ids ? ids.join(',') : '*'}`;
}

function evaluateAttackCampaignUncached(
  view: AiStateView,
  opponentId: number,
  config: AiConfig,
  options: AttackCampaignOptions
): AttackCampaign {
  const state = view.state;
  const income = getCampaignCreditIncome(state);
  const transport = getTroopTransportValue(state);
  const fixed = computeFixedCampaignCosts(state, opponentId, income, config);
  const planetsById = view.planetsById;
  const reachableStarIds = view.reachableStarIds;

  const enemyPlanets = view.knownPlanets.filter(
    (p) =>
      p.owner_id === opponentId &&
      p.star_id !== undefined &&
      (reachableStarIds.size === 0 || reachableStarIds.has(p.star_id)) &&
      (!options.targetPlanetIds || options.targetPlanetIds.has(p.id))
  );
  const requireProfit = options.requireProfit !== false;

  const byStar = new Map<number, PlanetWithStats[]>();
  for (const planet of enemyPlanets) {
    const group = byStar.get(planet.star_id) ?? [];
    group.push(planet);
    byStar.set(planet.star_id, group);
  }

  // Evaluate the highest-gain systems first, then reuse surviving ships for
  // later systems so the same fleet is not counted against multiple targets.
  const systemOrder = [...byStar.entries()]
    .map(([starId, planets]) => ({
      starId,
      planets,
      rawGain: planets.reduce(
        (sum, p) =>
          sum + planetCompensationValue(p.population ?? 0, p.max_pop, income, p.special ?? 'none'),
        0
      ),
    }))
    .sort((a, b) => b.rawGain - a.rawGain);

  let availableShips = state.ships.filter(
    (ship) => ship.owner_id === state.player.id && isArmedShip(ship, state.shipComponents)
  );
  const selectedSystems: SystemAssaultEstimate[] = [];

  for (const system of systemOrder) {
    const planetEstimates: PlanetAssaultEstimate[] = [];

    for (const planet of system.planets) {
      const defender = evaluateDiplomaticDefender(planet, opponentId, state);
      const ground = estimateMinimumInvasionTroops(
        attackerAttackValue(state),
        defender.troops,
        defender.troopAttack,
        defender.defense
      );
      if (!ground.viable) continue;

      const gain = planetCompensationValue(
        planet.population ?? 0,
        planet.max_pop,
        income,
        planet.special ?? 'none'
      );
      const troopCostStanding = standingValueOfPp(
        ground.troopLosses * transport.perTroopPp,
        income
      );
      if (requireProfit && gain <= troopCostStanding) continue;

      planetEstimates.push({
        planetId: planet.id,
        starId: planet.star_id,
        ownerId: opponentId,
        gain,
        requiredTroops: ground.requiredTroops,
        attackerSurvivors: ground.attackerSurvivors,
        troopLosses: ground.troopLosses,
        troopCostStanding,
        projectedDefenderTroops: defender.troops,
        projectedDefenderDefense: defender.defense,
      });
    }

    if (planetEstimates.length === 0) continue;

    const defenders = state.detectedEnemyShips.filter(
      (ship) => ship.owner_id === opponentId && shipAtStar(ship, system.starId, planetsById)
    );

    // All enemy planets at this star contribute orbital defenses to the same
    // space battle, even planets not selected for ground conquest.
    const allEnemyPlanetsAtStar = view.knownPlanets.filter(
      (p) => p.star_id === system.starId && p.owner_id === opponentId && (p.defense ?? 0) > 0
    );
    const planetDefenses = allEnemyPlanetsAtStar.map((p) => ({
      planetId: p.id,
      planetName: p.name ?? `Planet ${p.id}`,
      ownerId: opponentId,
      defense: p.defense ?? 0,
    }));

    const star = view.starsById.get(system.starId);
    const techNames = state.techNamesByPlayer?.[String(opponentId)] ?? [];
    const hasCombatConfig = state.shipComponents.length > 0 && state.hullSizes.length > 0;
    let attackerWon = true;
    let attackerLostShipIds: number[] = [];
    let attackerSurvivors = availableShips;
    if (hasCombatConfig && (defenders.length > 0 || planetDefenses.length > 0)) {
      const space = estimateSpaceBattleLosses({
        attackers: availableShips,
        defenders,
        componentConfigs: state.shipComponents,
        hullConfigs: state.hullSizes,
        planetDefenses,
        starName: star?.name ?? `Star ${system.starId}`,
        starId: system.starId,
        playerTechNames: new Map([[opponentId, techNames]]),
        surrenderChances: {
          [state.player.id]: state.player.surrender_chance ?? 0.2,
          [opponentId]: state.opponents[String(opponentId)]?.surrender_chance ?? 0.2,
        },
        xenoFriendliness: {
          [state.player.id]: state.player.xeno_friendliness ?? 1,
          [opponentId]: state.opponents[String(opponentId)]?.xeno_friendliness ?? 1,
        },
      });
      attackerWon = space.attackerWon;
      attackerLostShipIds = space.attackerLostShipIds;
      attackerSurvivors = space.attackerSurvivors.filter(
        (ship) => ship.owner_id === state.player.id
      );
    }

    if (!attackerWon) continue;

    const shipsById = new Map(availableShips.map((ship) => [ship.id, ship]));
    let shipLossPp = 0;
    for (const lostId of attackerLostShipIds) {
      const ship = shipsById.get(lostId);
      const design = ship?.design;
      if (!design) continue;
      shipLossPp += computeShipCost(
        design.hull_size,
        design.components,
        state.hullSizes,
        state.shipComponents
      );
    }

    const shipLossStanding = standingValueOfPp(shipLossPp, income);
    const gain = planetEstimates.reduce((sum, p) => sum + p.gain, 0);
    const troopLossStanding = planetEstimates.reduce((sum, p) => sum + p.troopCostStanding, 0);
    const totalCost = shipLossStanding + troopLossStanding;
    if (requireProfit && gain <= totalCost) continue;

    const requiredTroopCapacity = planetEstimates.reduce((sum, p) => sum + p.requiredTroops, 0);
    selectedSystems.push({
      starId: system.starId,
      ownerId: opponentId,
      planetIds: planetEstimates.map((p) => p.planetId),
      planets: planetEstimates,
      gain,
      shipLossPp,
      shipLossStanding,
      troopLossStanding,
      totalCost,
      netValue: gain - totalCost,
      requiredTroopCapacity,
      requiredTransports: Math.ceil(requiredTroopCapacity / transport.capacity),
    });

    availableShips = attackerSurvivors;
  }

  const planets = selectedSystems.flatMap((system) => system.planets);
  const totalGain = selectedSystems.reduce((sum, system) => sum + system.gain, 0);
  const shipLossPp = selectedSystems.reduce((sum, system) => sum + system.shipLossPp, 0);
  const shipLossStanding = selectedSystems.reduce(
    (sum, system) => sum + system.shipLossStanding,
    0
  );
  const troopLossStanding = selectedSystems.reduce(
    (sum, system) => sum + system.troopLossStanding,
    0
  );
  const totalCost = shipLossStanding + troopLossStanding + fixed.total;
  const requiredTroopCapacity = selectedSystems.reduce(
    (sum, system) => sum + system.requiredTroopCapacity,
    0
  );
  const margin = Math.max(0, config.military.attackProfitMargin);
  const approved = planets.length > 0 && totalGain > totalCost * (1 + margin);

  return {
    opponentId,
    approved,
    systems: selectedSystems,
    planets,
    targetPlanetIds: planets.map((planet) => planet.planetId),
    totalGain,
    shipLossPp,
    shipLossStanding,
    troopLossStanding,
    tradeLossStanding: fixed.tradeLossStanding,
    tradeBreakPenalty: fixed.tradeBreakPenalty,
    treatyBreakPenalty: fixed.treatyBreakPenalty,
    warDeclarationPenalty: fixed.warDeclarationPenalty,
    totalCost,
    netValue: totalGain - totalCost,
    requiredTroopCapacity,
    requiredTransports: selectedSystems.reduce((sum, system) => sum + system.requiredTransports, 0),
  };
}

function knownOpponentIdsForCampaigns(view: AiStateView): Set<number> {
  const opponents = new Set<number>();
  const playerId = view.state.player.id;
  for (const planet of view.knownPlanets) {
    if (planet.owner_id !== null && planet.owner_id !== playerId) opponents.add(planet.owner_id);
  }
  return opponents;
}

/** Create a per-turn evaluator memoizing campaign evaluations. */
export function createCampaignEvaluator(
  input: CampaignInput,
  config: AiConfig = DEFAULT_AI_CONFIG
): CampaignEvaluator {
  const view = resolveStateView(input, config);
  const cache = new Map<string, AttackCampaign>();
  return (opponentId, options = {}) => {
    const key = campaignCacheKey(opponentId, options);
    const cached = cache.get(key);
    if (cached) return cached;
    const campaign = evaluateAttackCampaignUncached(view, opponentId, config, options);
    cache.set(key, campaign);
    return campaign;
  };
}

/**
 * Evaluate a complete attack campaign against one opponent using expected
 * diplomatic gain versus military, trade and diplomatic costs.
 */
export function evaluateAttackCampaign(
  input: CampaignInput,
  opponentId: number,
  config: AiConfig = DEFAULT_AI_CONFIG,
  options: AttackCampaignOptions = {},
  evaluator?: CampaignEvaluator
): AttackCampaign {
  if (evaluator) return evaluator(opponentId, options);
  const view = resolveStateView(input, config);
  return evaluateAttackCampaignUncached(view, opponentId, config, options);
}

/** Evaluate campaigns against every opponent with known planets. */
export function evaluateAllAttackCampaigns(
  input: CampaignInput,
  config: AiConfig = DEFAULT_AI_CONFIG,
  evaluator?: CampaignEvaluator
): Map<number, AttackCampaign> {
  const view = resolveStateView(input, config);
  const evaluate = evaluator ?? createCampaignEvaluator(view, config);
  const campaigns = new Map<number, AttackCampaign>();
  for (const opponentId of knownOpponentIdsForCampaigns(view)) {
    campaigns.set(opponentId, evaluate(opponentId));
  }
  return campaigns;
}
