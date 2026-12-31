import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { FleetsRepo } from '../db/repositories/FleetsRepo.js';
import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { ShipBuildQueueRepo } from '../db/repositories/ShipBuildQueueRepo.js';
import { ExploredStarsRepo } from '../db/repositories/ExploredStarsRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { PlayerResearchAllocationRepo } from '../db/repositories/PlayerResearchAllocationRepo.js';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TributesRepo } from '../db/repositories/TributesRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import { listPendingTreatyOffersForPlayer } from './pendingTreatyOffers.js';
import {
  calculatePlanetStats,
  calculateResearchOutput,
  computeVisibleShips,
  computeTechBonuses,
  computeVisibleTechIds,
  resolveTechEffects,
  getCategoryLevelCost,
  TECH_CATEGORIES,
  stateFromStanding,
  treatySharesShips,
  treatySharesAllVisibility,
  computeTradeIncome,
  computeJointResearchBonuses,
  planetTerraformingParams,
  resolveEffectivePlanetAllocation,
  computeShipWarpStatus,
} from '@mooo/shared';
import type {
  GameStateResponse,
  PlanetWithStats,
  ApiResearchState,
  CompletedTechInfo,
  DiplomaticState as ApiDiplomaticState,
  TreatyType,
  TechCategory,
  PlayerMaxTechLevels,
  CategoryLevelTechs,
  BattleReport,
  BattleResult,
  GroundBattleResult,
  TreatyBreakEvent,
  Ship,
  Planet,
  Tech,
  ShipDesign,
  PlanetSpecialBonus,
  Star,
} from '@mooo/shared';
import { loadConfigSnapshot } from './configSnapshot.js';
import { enrichShips } from './shipView.js';
import { loadTreatyMap } from './treaties.js';
import { buildWarpDisruptorFields, makeFieldProtectionChecker } from './warpFields.js';

export interface VictoryState {
  gameOver: boolean;
  victoryType: 'conquest' | 'diplomacy' | null;
  winner: { id: number; name: string } | null;
}

interface GameStateBase {
  currentPlayerId: number;
  stars: Star[];
  playerData: Awaited<ReturnType<typeof PlayersRepo.getKnownDataFor>>;
  ownedPlanets: Planet[];
  allNonOwnedPlanets: Planet[];
  allPlanets: Planet[];
  planetsById: Map<number, Planet>;
  allShips: Ship[];
  allDesigns: ShipDesign[];
  playerTreaties: Awaited<ReturnType<typeof TreatiesRepo.getPlayerTreaties>>;
  treatiesByOpponent: Map<number, { treatyType: TreatyType; lastProposalTurn: number }>;
  allTechsResolved: Tech[];
  researchedTechIds: number[];
  techBonuses: Record<string, number>;
  exploredStarIds: Set<number>;
  visibility: ReturnType<typeof computeVisibleShips>;
  shipsWithDesign: Ship[];
  ownedWithStats: Record<string, PlanetWithStats>;
  exploredWithStats: Record<string, PlanetWithStats>;
  researchPerTurn: number;
  baseResearchPerTurn: number;
  jointResearchBonusPerTurn: number;
  jointResearchFactorsByPlanet: Record<string, number>;
  tradeIncome: ReturnType<typeof computeTradeIncome>;
  tradeIncomeByPlanet: Record<string, number>;
  jointResearch: ReturnType<typeof computeJointResearchBonuses>;
  jointResearchBonusByPlanet: Record<string, number>;
  jointResearchTechMultipliers: Map<number, number>;
  playerFleets: Awaited<ReturnType<typeof FleetsRepo.getByOwner>>;
  shipBuildQueues: Record<string, Awaited<ReturnType<typeof ShipBuildQueueRepo.getByStar>>>;
  config: Awaited<ReturnType<typeof loadConfigSnapshot>>;
  galaxyScale: number;
}

async function loadGameStateBase(currentPlayerId: number): Promise<GameStateBase> {
  const config = await loadConfigSnapshot();
  const [
    stars,
    playerData,
    storedOwnedPlanets,
    allNonOwnedPlanets,
    allShips,
    allShipDesigns,
    playerTreaties,
    researchedTechIds,
    allTechsResolved,
    playerFleets,
    allPlayers,
    treatyMap,
  ] = await Promise.all([
    StarsRepo.getAll(),
    PlayersRepo.getKnownDataFor(currentPlayerId),
    PlanetsRepo.getByOwner(currentPlayerId),
    PlanetsRepo.getNotOwnedBy(currentPlayerId),
    ShipsRepo.getAll(),
    ShipDesignsRepo.getAll(),
    TreatiesRepo.getPlayerTreaties(currentPlayerId),
    PlayerTechsRepo.getPlayerTechs(currentPlayerId),
    TechRepo.getAll(),
    FleetsRepo.getByOwner(currentPlayerId),
    PlayersRepo.getAll(),
    loadTreatyMap(),
  ]);

  const currentPlayer = playerData.player[currentPlayerId];
  const speciesBase = await GameConfigRepo.getSpeciesBaseValues(currentPlayer.species ?? 'Human');
  const resolved = resolveTechEffects(allTechsResolved, config.galaxyScale, speciesBase);
  const researchedTechsForBonuses = resolved.filter((t) => researchedTechIds.includes(t.id));
  const techBonuses = computeTechBonuses(researchedTechsForBonuses);
  const starsById = new Map(stars.map((s) => [s.id, s]));
  const populationFactors = Object.fromEntries(
    config.planetEnvironments.map((env) => [env.environment, env.population_factor])
  );
  const ownedPlanets = storedOwnedPlanets.map((planet) => {
    const terraforming = planetTerraformingParams(
      planet,
      currentPlayer,
      populationFactors,
      config.planetSizes
    );
    const allocation = resolveEffectivePlanetAllocation(
      planet,
      currentPlayer,
      config.planetSpecials,
      techBonuses,
      starsById.get(planet.star_id),
      terraforming
    );
    return { ...planet, ...allocation.sliders, focus: allocation.focus };
  });

  const allPlanets = [...ownedPlanets, ...allNonOwnedPlanets];
  const planetsById = new Map(allPlanets.map((p) => [p.id, p]));
  const treatiesByOpponent = new Map<
    number,
    { treatyType: TreatyType; lastProposalTurn: number }
  >();
  for (const [oppId, treaty] of playerTreaties) {
    treatiesByOpponent.set(oppId, {
      treatyType: treaty.treatyType,
      lastProposalTurn: treaty.lastProposalTurn,
    });
  }

  const exploredStarIds = new Set(await ExploredStarsRepo.getByPlayer(currentPlayerId));
  for (const [allyId, treaty] of playerTreaties) {
    if (!treatySharesAllVisibility(treaty.treatyType)) continue;
    for (const starId of await ExploredStarsRepo.getByPlayer(allyId)) {
      exploredStarIds.add(starId);
    }
  }

  const exploredPlanets = allNonOwnedPlanets.filter((p) => exploredStarIds.has(p.star_id));
  const ownedWithStats: Record<string, PlanetWithStats> = {};
  let researchPerTurn = 0;
  for (const planet of ownedPlanets) {
    researchPerTurn += calculateResearchOutput(
      planet,
      currentPlayer,
      config.planetSpecials,
      techBonuses
    );
    ownedWithStats[planet.id] = {
      ...planet,
      stats: calculatePlanetStats(planet, currentPlayer, config.planetSpecials, techBonuses),
    };
  }
  const exploredWithStats: Record<string, PlanetWithStats> = {};
  for (const planet of exploredPlanets) {
    exploredWithStats[planet.id] = {
      ...planet,
      stats: calculatePlanetStats(planet, currentPlayer, config.planetSpecials, techBonuses),
    };
  }

  const designsById = new Map(allShipDesigns.map((d) => [d.id, d]));
  const shipsWithDesign = enrichShips(allShips, designsById, planetsById, {
    starsById,
    playerId: currentPlayerId,
  });
  const warpFields = buildWarpDisruptorFields(allPlayers, allPlanets, starsById);
  const playersById = new Map(allPlayers.map((p) => [p.id, p]));
  for (const ship of shipsWithDesign) {
    if (ship.location_type !== 'transit') continue;
    const originStar = starsById.get(ship.location_id);
    const destStar = ship.dest_star_id != null ? starsById.get(ship.dest_star_id) : null;
    if (!originStar || !destStar) continue;
    const owner = playersById.get(ship.owner_id);
    const status = computeShipWarpStatus(ship, originStar, destStar, warpFields, {
      hasDeepWarpBubble: owner?.deep_warp_bubble === 1,
      isProtected: makeFieldProtectionChecker(ship.owner_id, treatyMap),
    });
    ship.warp_disrupted = status.disrupted;
    ship.deep_warp_bubble_active = status.deepWarpBubbleActive;
    ship.warp_redirect_blocked = status.redirectBlocked;
  }

  const visibility = computeVisibleShips(
    currentPlayerId,
    shipsWithDesign,
    ownedPlanets,
    allPlanets,
    stars,
    currentPlayer.detection_range,
    currentPlayer.ship_detection_range
  );

  if (playerTreaties.size > 0) {
    for (const [allyId, treaty] of playerTreaties) {
      if (!treatySharesShips(treaty.treatyType)) continue;
      const allyShips = allShips.filter(
        (s) => s.owner_id === allyId && s.location_type !== 'transit'
      );
      for (const allyShip of allyShips) {
        const alreadyVisible =
          visibility.detected.some((s) => s.id === allyShip.id) ||
          visibility.spotted.some((s) => s.id === allyShip.id);
        if (!alreadyVisible) {
          const [enrichedAllyShip] = enrichShips([allyShip], designsById, planetsById);
          visibility.detected.push(enrichedAllyShip);
        }
      }
    }
  }

  const tradePairs = [...playerTreaties.entries()]
    .filter(([, treaty]) => treaty.tradeActive)
    .map(([opponentId]) => ({
      player1Id: Math.min(currentPlayerId, opponentId),
      player2Id: Math.max(currentPlayerId, opponentId),
    }));
  const jointPairs = [...playerTreaties.entries()]
    .filter(([, treaty]) => treaty.jointResearchActive)
    .map(([opponentId]) => ({
      player1Id: Math.min(currentPlayerId, opponentId),
      player2Id: Math.max(currentPlayerId, opponentId),
    }));
  const agreementPartnerIds = [
    ...new Set([
      ...tradePairs.map((pair) =>
        pair.player1Id === currentPlayerId ? pair.player2Id : pair.player1Id
      ),
      ...jointPairs.map((pair) =>
        pair.player1Id === currentPlayerId ? pair.player2Id : pair.player1Id
      ),
    ]),
  ];
  const agreementPartners = await Promise.all(
    agreementPartnerIds.map((id) => PlayersRepo.getById(id))
  );
  const agreementPlayers = [
    currentPlayer,
    ...agreementPartners.filter((p): p is NonNullable<typeof p> => !!p),
  ];
  const agreementTechBonuses = new Map<number, Record<string, number>>([
    [currentPlayerId, techBonuses],
  ]);
  await Promise.all(
    agreementPartners
      .filter((partner): partner is NonNullable<typeof partner> => !!partner)
      .map(async (partner) => {
        const techIds = await PlayerTechsRepo.getPlayerTechs(partner.id);
        agreementTechBonuses.set(
          partner.id,
          computeTechBonuses(resolved.filter((tech) => techIds.includes(tech.id)))
        );
      })
  );
  const tradeIncome = computeTradeIncome(
    allPlanets,
    agreementPlayers,
    stars,
    tradePairs,
    config.planetSpecials,
    agreementTechBonuses
  );
  const tradeIncomeByPlanet = Object.fromEntries(tradeIncome.byPlanet.get(currentPlayerId) ?? []);
  const jointResearch = computeJointResearchBonuses(
    allPlanets,
    agreementPlayers,
    stars,
    jointPairs,
    config.planetSpecials,
    agreementTechBonuses
  );
  const jointResearchTechMultipliers = new Map(
    agreementPlayers.map((player) => [
      player.id,
      agreementTechBonuses.get(player.id)?.['research'] ?? 1,
    ])
  );
  const currentResearchMultiplier = jointResearchTechMultipliers.get(currentPlayerId) ?? 1;
  const baseResearchPerTurn = researchPerTurn * currentResearchMultiplier;
  const jointResearchBonusPerTurn =
    (jointResearch.byPlayer.get(currentPlayerId) ?? 0) * currentResearchMultiplier;
  const totalResearchPerTurn = baseResearchPerTurn + jointResearchBonusPerTurn;
  const jointResearchBonusByPlanet = Object.fromEntries(
    [...(jointResearch.byPlanet.get(currentPlayerId) ?? [])].map(([planetId, value]) => [
      planetId,
      value * currentResearchMultiplier,
    ])
  );
  const jointResearchFactorsByPlanet = Object.fromEntries(
    jointResearch.factorByPlanet.get(currentPlayerId) ?? []
  );

  const ownedStarIds = [...new Set(ownedPlanets.map((p) => p.star_id))];
  const shipBuildQueues: GameStateBase['shipBuildQueues'] = {};
  for (const starId of ownedStarIds) {
    const items = await ShipBuildQueueRepo.getByStar(starId, currentPlayerId);
    if (items.length > 0) shipBuildQueues[String(starId)] = items;
  }

  return {
    currentPlayerId,
    stars,
    playerData,
    ownedPlanets,
    allNonOwnedPlanets,
    allPlanets,
    planetsById,
    allShips,
    allDesigns: allShipDesigns,
    playerTreaties,
    treatiesByOpponent,
    allTechsResolved: resolved,
    researchedTechIds,
    techBonuses,
    exploredStarIds,
    visibility,
    shipsWithDesign,
    ownedWithStats,
    exploredWithStats,
    researchPerTurn: totalResearchPerTurn,
    baseResearchPerTurn,
    jointResearchBonusPerTurn,
    jointResearchFactorsByPlanet,
    tradeIncome,
    tradeIncomeByPlanet,
    jointResearch,
    jointResearchBonusByPlanet,
    jointResearchTechMultipliers,
    playerFleets,
    shipBuildQueues,
    config,
    galaxyScale: config.galaxyScale,
  };
}

export async function buildResearchStateForPlayer(
  currentPlayerId: number,
  completedTechs: CompletedTechInfo[] = [],
  base?: Pick<
    GameStateBase,
    | 'playerData'
    | 'ownedPlanets'
    | 'researchPerTurn'
    | 'baseResearchPerTurn'
    | 'jointResearchBonusPerTurn'
    | 'jointResearchFactorsByPlanet'
    | 'jointResearchTechMultipliers'
    | 'jointResearch'
    | 'allTechsResolved'
    | 'researchedTechIds'
    | 'ownedWithStats'
  >
): Promise<ApiResearchState> {
  const playerData = base?.playerData ?? (await PlayersRepo.getKnownDataFor(currentPlayerId));
  const currentPlayer = playerData.player[currentPlayerId];
  const allTechsResolved = base?.allTechsResolved ?? (await TechRepo.getAll());
  const researchedTechIds =
    base?.researchedTechIds ?? (await PlayerTechsRepo.getPlayerTechs(currentPlayerId));

  let baseResearchPerTurn = base?.baseResearchPerTurn;
  let jointResearchBonusPerTurn = base?.jointResearchBonusPerTurn;
  let jointResearchFactorsByPlanet = base?.jointResearchFactorsByPlanet;
  if (baseResearchPerTurn === undefined || jointResearchBonusPerTurn === undefined) {
    const [storedOwnedPlanets, config, stars, playerTreaties, allPlanets] = await Promise.all([
      PlanetsRepo.getByOwner(currentPlayerId),
      loadConfigSnapshot(),
      StarsRepo.getAll(),
      TreatiesRepo.getPlayerTreaties(currentPlayerId),
      PlanetsRepo.getAll(),
    ]);
    const techBonuses = computeTechBonuses(
      allTechsResolved.filter((t) => researchedTechIds.includes(t.id))
    );
    const starsById = new Map(stars.map((star) => [star.id, star]));
    const populationFactors = Object.fromEntries(
      config.planetEnvironments.map((env) => [env.environment, env.population_factor])
    );
    let rawResearch = 0;
    for (const storedPlanet of storedOwnedPlanets) {
      const terraforming = planetTerraformingParams(
        storedPlanet,
        currentPlayer,
        populationFactors,
        config.planetSizes
      );
      const allocation = resolveEffectivePlanetAllocation(
        storedPlanet,
        currentPlayer,
        config.planetSpecials,
        techBonuses,
        starsById.get(storedPlanet.star_id),
        terraforming
      );
      const planet = { ...storedPlanet, ...allocation.sliders, focus: allocation.focus };
      rawResearch += calculateResearchOutput(
        planet,
        currentPlayer,
        config.planetSpecials,
        techBonuses
      );
    }
    const researchMultiplier = techBonuses['research'] ?? 1;
    baseResearchPerTurn = rawResearch * researchMultiplier;
    const jointPairs = [...playerTreaties.entries()]
      .filter(([, treaty]) => treaty.jointResearchActive)
      .map(([opponentId]) => ({
        player1Id: Math.min(currentPlayerId, opponentId),
        player2Id: Math.max(currentPlayerId, opponentId),
      }));
    const allPlayers = await PlayersRepo.getAll();
    const bonusesByPlayer = new Map<number, Record<string, number>>();
    for (const player of allPlayers) {
      const techIds = await PlayerTechsRepo.getPlayerTechs(player.id);
      bonusesByPlayer.set(
        player.id,
        computeTechBonuses(allTechsResolved.filter((tech) => techIds.includes(tech.id)))
      );
    }
    const joint = computeJointResearchBonuses(
      allPlanets,
      allPlayers,
      stars,
      jointPairs,
      config.planetSpecials,
      bonusesByPlayer
    );
    jointResearchBonusPerTurn = (joint.byPlayer.get(currentPlayerId) ?? 0) * researchMultiplier;
    jointResearchFactorsByPlanet = Object.fromEntries(
      joint.factorByPlanet.get(currentPlayerId) ?? []
    );
  }
  const researchPerTurn = baseResearchPerTurn + jointResearchBonusPerTurn;

  const [currentLevels, researchAllocation, researchProgress] = await Promise.all([
    PlayerResearchAllocationRepo.getCurrentTechLevels(currentPlayerId),
    PlayerResearchAllocationRepo.getPlayerAllocation(currentPlayerId),
    PlayerResearchAllocationRepo.getPlayerProgress(currentPlayerId),
  ]);

  const maxLevels: PlayerMaxTechLevels = {
    industry: 0,
    research: 0,
    defense: 0,
    planetology: 0,
    propulsion: 0,
    sociology: 0,
  };
  for (const techId of researchedTechIds) {
    const t = allTechsResolved.find((x) => x.id === techId);
    if (t) maxLevels[t.category] = Math.max(maxLevels[t.category] ?? 0, t.level);
  }

  const visibleTechIds = computeVisibleTechIds(allTechsResolved, maxLevels);
  const visibleTechs = allTechsResolved.filter((t) => visibleTechIds.has(t.id));
  const categoryTechs: Record<TechCategory, CategoryLevelTechs[]> = {
    industry: [],
    research: [],
    defense: [],
    planetology: [],
    propulsion: [],
    sociology: [],
  };
  for (const cat of [...TECH_CATEGORIES] as TechCategory[]) {
    const catTechs = visibleTechs.filter((t) => t.category === cat);
    const levels = Array.from(new Set(catTechs.map((t) => t.level))).sort((a, b) => a - b);
    categoryTechs[cat] = levels.map((lvl) => ({
      level: lvl,
      cost: getCategoryLevelCost(allTechsResolved, cat, lvl),
      techs: catTechs.filter((t) => t.level === lvl),
    }));
  }

  const researchedTechNames = allTechsResolved
    .filter((t) => researchedTechIds.includes(t.id))
    .map((t) => t.name);

  return {
    points: currentPlayer.research_points,
    researchPerTurn,
    baseResearchPerTurn,
    jointResearchBonusPerTurn,
    jointResearchFactorsByPlanet,
    allocation: researchAllocation,
    progress: researchProgress,
    currentLevels,
    maxLevels,
    researchedTechIds,
    researchedTechNames,
    visibleTechs,
    categoryTechs,
    completedTechs,
  };
}

export async function buildResearchResponse(
  currentPlayerId: number,
  completedTechs: CompletedTechInfo[] = []
): Promise<ApiResearchState> {
  return buildResearchStateForPlayer(currentPlayerId, completedTechs);
}

async function buildDiplomaticStates(
  base: GameStateBase,
  battles: (BattleReport | BattleResult | GroundBattleResult)[]
): Promise<ApiDiplomaticState[]> {
  const {
    currentPlayerId,
    visibility,
    playerData,
    treatiesByOpponent,
    playerTreaties,
    tradeIncome,
    jointResearch,
    jointResearchTechMultipliers,
  } = base;
  const spaceBattles = battles.filter(
    (b) => !('battleType' in b) || b.battleType !== 'ground'
  ) as BattleResult[];
  const persistedEntries = await DiplomaticStatesRepo.getAllEntries(currentPlayerId);
  const tributeMap = await TributesRepo.getForPlayer(currentPlayerId);
  const trackingMap = await TreatiesRepo.getTrackingForPlayer(currentPlayerId);
  const activeTributesByOpponent = new Map<
    number,
    {
      payerId: number;
      recipientId: number;
      amountPerTurn: number;
      turnsRemaining: number;
    }
  >();
  for (const tribute of tributeMap.values()) {
    const opponentId = tribute.payerId === currentPlayerId ? tribute.recipientId : tribute.payerId;
    activeTributesByOpponent.set(opponentId, {
      payerId: tribute.payerId,
      recipientId: tribute.recipientId,
      amountPerTurn: tribute.amountPerTurn,
      turnsRemaining: tribute.turnsRemaining,
    });
  }

  const opponentEncountered = new Set<number>(persistedEntries.keys());
  for (const battle of spaceBattles) {
    if (battle.attackerOwnerId === currentPlayerId && battle.defenderOwnerId !== 0) {
      opponentEncountered.add(battle.defenderOwnerId);
    }
    if (battle.defenderOwnerId === currentPlayerId && battle.attackerOwnerId !== 0) {
      opponentEncountered.add(battle.attackerOwnerId);
    }
  }
  for (const ship of [...visibility.detected, ...visibility.spotted]) {
    if (ship.owner_id !== currentPlayerId) opponentEncountered.add(ship.owner_id);
  }

  const oppIds = Object.keys(playerData.opponents)
    .map(Number)
    .filter((id) => opponentEncountered.has(id));
  const opponentTechMap = new Map<number, number[]>();
  const opponentStandingMap = new Map<number, number>();
  await Promise.all(
    oppIds.map(async (oppId) => {
      const [techs, standing] = await Promise.all([
        PlayerTechsRepo.getPlayerTechs(oppId),
        DiplomaticStatesRepo.getStanding(oppId, currentPlayerId),
      ]);
      opponentTechMap.set(oppId, techs);
      opponentStandingMap.set(oppId, standing);
    })
  );

  return oppIds.map((oppId) => {
    const entry = persistedEntries.get(oppId);
    const standing = opponentStandingMap.get(oppId) ?? 0;
    const treatyType = treatiesByOpponent.get(oppId)?.treatyType;
    const treatyRecord = playerTreaties.get(oppId);
    const tracking = trackingMap.get(oppId);
    const derivedState: ApiDiplomaticState['state'] =
      treatyType === 'war' ? 'war' : stateFromStanding(standing);
    return {
      opponentId: oppId,
      standing,
      state: derivedState,
      techsShared: entry?.techsShared ?? [],
      opponentTechIds: opponentTechMap.get(oppId) ?? [],
      activeTribute: activeTributesByOpponent.get(oppId),
      treaty: treatyType,
      tradeActive: treatyRecord?.tradeActive ?? false,
      ownTradeIncome: tradeIncome.byPartner.get(currentPlayerId)?.get(oppId) ?? 0,
      partnerTradeIncome: tradeIncome.byPartner.get(oppId)?.get(currentPlayerId) ?? 0,
      jointResearchActive: treatyRecord?.jointResearchActive ?? false,
      ownJointResearchBonus:
        (jointResearch.byPartner.get(currentPlayerId)?.get(oppId) ?? 0) *
        (jointResearchTechMultipliers.get(currentPlayerId) ?? 1),
      partnerJointResearchBonus:
        (jointResearch.byPartner.get(oppId)?.get(currentPlayerId) ?? 0) *
        (jointResearchTechMultipliers.get(oppId) ?? 1),
      lastProposalTurn: tracking ?? treatyRecord?.lastProposalTurn,
    };
  });
}

export async function buildGameStateResponse(
  currentPlayerId: number,
  completedTechs: CompletedTechInfo[] = [],
  battles: BattleReport[] = [],
  treatyBreakEvents: TreatyBreakEvent[] = [],
  victory: VictoryState = { gameOver: false, victoryType: null, winner: null }
): Promise<GameStateResponse> {
  const base = await loadGameStateBase(currentPlayerId);
  const currentPlayer = base.playerData.player[currentPlayerId];
  const researchState = await buildResearchStateForPlayer(currentPlayerId, completedTechs, base);
  const diplomaticStates = await buildDiplomaticStates(base, battles);
  const pendingTreatyOffers = await listPendingTreatyOffersForPlayer(currentPlayerId);

  return {
    message: 'success',
    gameId: await GameConfigRepo.getGameId(),
    turn: currentPlayer.turn,
    gameOver: victory.gameOver,
    victoryType: victory.victoryType,
    winner: victory.winner,
    stars: base.stars,
    planets: {
      owned: base.ownedWithStats,
      explored: base.exploredWithStats,
    },
    tradeIncomeByPlanet: base.tradeIncomeByPlanet,
    jointResearchBonusByPlanet: base.jointResearchBonusByPlanet,
    players: base.playerData,
    ships: {
      own: base.visibility.own,
      detected: base.visibility.detected,
      spotted: base.visibility.spotted,
    },
    research: researchState,
    diplomaticStates,
    battles,
    treatyBreakEvents,
    pendingTreatyOffers,
    config: {
      species: base.config.species,
      speciesFtlSpeeds: base.config.speciesFtlSpeeds,
      planetSpecials: base.config.planetSpecials as unknown as PlanetSpecialBonus[],
      starTypes: base.config.starTypes,
      shipDesigns: await ShipDesignsRepo.getForPlayer(currentPlayerId),
      shipBuildQueues: base.shipBuildQueues,
      hullSizes: base.config.hullConfigs,
      shipComponents: await GameConfigRepo.getShipComponentsForPlayer(currentPlayerId),
      allShipComponents: base.config.componentConfigs,
      planetEnvironments: base.config.planetEnvironments,
      planetSizes: base.config.planetSizes,
      techBonuses: base.techBonuses,
      galaxyScale: base.galaxyScale,
      fleets: base.playerFleets,
    },
  };
}
