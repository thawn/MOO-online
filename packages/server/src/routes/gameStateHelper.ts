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
} from '@mooo/shared';
import type { TreatyType } from '@mooo/shared';
import type {
  GameStateResponse,
  PlanetWithStats,
  ApiResearchState,
  CompletedTechInfo,
} from '@mooo/shared';
import type { DiplomaticState as ApiDiplomaticState } from '@mooo/shared';
import type { TechCategory, PlayerMaxTechLevels, CategoryLevelTechs } from '@mooo/shared';
import { DiplomaticStatesRepo } from '../db/repositories/DiplomaticStatesRepo.js';
import { TributesRepo } from '../db/repositories/TributesRepo.js';
import { TreatiesRepo } from '../db/repositories/TreatiesRepo.js';
import type { BattleReport, BattleResult, TreatyBreakEvent } from '@mooo/shared';

/**
 * Build the full game state response for a given player.
 * Computes planet stats on the fly — never reads/writes a stats column.
 */
export interface VictoryState {
  gameOver: boolean;
  victoryType: 'conquest' | 'diplomacy' | null;
  winner: { id: number; name: string } | null;
}

export async function buildGameStateResponse(
  currentPlayerId: number,
  completedTechs: CompletedTechInfo[] = [],
  battles: BattleReport[] = [],
  treatyBreakEvents: TreatyBreakEvent[] = [],
  victory: VictoryState = { gameOver: false, victoryType: null, winner: null }
): Promise<GameStateResponse> {
  const [
    stars,
    playerData,
    ownedPlanets,
    allNonOwnedPlanets,
    planetSpecials,
    starTypes,
    species,
    speciesFtlSpeeds,
    allShips,
    allShipDesigns,
    playerShipDesigns,
    hullSizes,
    shipComponents,
    allShipComponents,
    planetEnvironments,
    planetSizes,
  ] = await Promise.all([
    StarsRepo.getAll(),
    PlayersRepo.getKnownDataFor(currentPlayerId),
    PlanetsRepo.getByOwner(currentPlayerId),
    PlanetsRepo.getNotOwnedBy(currentPlayerId),
    GameConfigRepo.getPlanetSpecialBonuses(),
    GameConfigRepo.getStarTypeConfigs(),
    GameConfigRepo.listSpeciesNames(),
    GameConfigRepo.getSpeciesFtlSpeeds(),
    ShipsRepo.getAll(),
    ShipDesignsRepo.getAll(),
    ShipDesignsRepo.getForPlayer(currentPlayerId),
    GameConfigRepo.getHullSizes(),
    GameConfigRepo.getShipComponentsForPlayer(currentPlayerId),
    GameConfigRepo.getShipComponents(),
    GameConfigRepo.getPlanetEnvironments(),
    GameConfigRepo.getPlanetSizes(),
  ]);

  // We need the current player's data to compute stats
  const currentPlayer = playerData.player[currentPlayerId];

  // Compute tech bonuses early for use in planet stats
  const [allTechs, researchedTechIds, galaxyScale, speciesBase, playerFleets] = await Promise.all([
    TechRepo.getAll(),
    PlayerTechsRepo.getPlayerTechs(currentPlayerId),
    GameConfigRepo.getGameConfig('galaxy_scale'),
    GameConfigRepo.getSpeciesBaseValues(currentPlayer.species ?? 'Human'),
    FleetsRepo.getByOwner(currentPlayerId),
  ]);
  const allTechsResolved = resolveTechEffects(allTechs, galaxyScale, speciesBase);
  const researchedTechsForBonuses = allTechsResolved.filter((t) =>
    researchedTechIds.includes(t.id)
  );
  const researchedTechNames = allTechsResolved
    .filter((t) => researchedTechIds.includes(t.id))
    .map((t) => t.name);
  const techBonuses = computeTechBonuses(researchedTechsForBonuses);

  const allPlanets = [...ownedPlanets, ...allNonOwnedPlanets];
  const planetsById = new Map(allPlanets.map((p) => [p.id, p]));

  // Load active treaties for the current player
  const playerTreaties = await TreatiesRepo.getPlayerTreaties(currentPlayerId);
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

  // Determine which star IDs are currently visible (owned planet or own ship present)
  const currentlyVisibleStarIds = new Set<number>(ownedPlanets.map((p) => p.star_id));
  const ownShips = allShips.filter((s) => s.owner_id === currentPlayerId);
  for (const ship of ownShips) {
    if (ship.location_type === 'star') {
      currentlyVisibleStarIds.add(ship.location_id);
    }
    if (ship.location_type === 'planet') {
      const planet = planetsById.get(ship.location_id);
      if (planet) currentlyVisibleStarIds.add(planet.star_id);
    }
    if (ship.location_type === 'transit') {
      currentlyVisibleStarIds.add(ship.location_id);
    }
  }

  // Persist any newly explored stars
  await ExploredStarsRepo.markExplored(currentPlayerId, [...currentlyVisibleStarIds]);

  // Load full set of historically explored stars (persisted)
  const exploredStarIdList = await ExploredStarsRepo.getByPlayer(currentPlayerId);
  const exploredStarIds = new Set<number>(exploredStarIdList);

  const exploredPlanets = allNonOwnedPlanets.filter((p) => exploredStarIds.has(p.star_id));

  const ownedWithStats: Record<string, PlanetWithStats> = {};
  let researchPerTurn = 0;
  for (const planet of ownedPlanets) {
    researchPerTurn += calculateResearchOutput(planet, currentPlayer, planetSpecials, techBonuses);
    const stats = calculatePlanetStats(planet, currentPlayer, planetSpecials, techBonuses);
    ownedWithStats[planet.id] = { ...planet, stats };
  }

  const exploredWithStats: Record<string, PlanetWithStats> = {};
  for (const planet of exploredPlanets) {
    exploredWithStats[planet.id] = {
      ...planet,
      stats: calculatePlanetStats(planet, currentPlayer, planetSpecials, techBonuses),
    };
  }

  const starsById = new Map(stars.map((s) => [s.id, s]));

  // Denormalize ship designs onto ships (all designs so opponent ships get their design too)
  // Also resolve star_id for planet-located ships so the client can render them
  // without needing full planet visibility.
  const designsById = new Map(allShipDesigns.map((d) => [d.id, d]));
  const shipsWithDesign = allShips.map((ship) => {
    const shipStarId =
      ship.location_type === 'planet'
        ? (planetsById.get(ship.location_id)?.star_id ?? null)
        : ship.location_type === 'star'
          ? ship.location_id
          : null;
    const starDefendOnly =
      shipStarId && starsById.has(shipStarId) ? starsById.get(shipStarId)!.defend_only_owners : '';
    const defendOnlySet = new Set(starDefendOnly.split(',').filter(Boolean).map(Number));
    return {
      ...ship,
      design: designsById.get(ship.design_id),
      star_id: shipStarId,
      is_stand_down: defendOnlySet.has(currentPlayerId),
    };
  });

  // Compute visibility
  const visibility = computeVisibleShips(
    currentPlayerId,
    shipsWithDesign,
    ownedPlanets,
    allPlanets,
    stars,
    currentPlayer.detection_range,
    currentPlayer.ship_detection_range
  );

  // Alliance/MD shared ship visibility
  if (playerTreaties.size > 0) {
    for (const [allyId, treaty] of playerTreaties) {
      if (!treatySharesShips(treaty.treatyType)) continue;

      // Get ally's ships and share them as detected
      const allyShips = allShips.filter(
        (s) => s.owner_id === allyId && s.location_type !== 'transit'
      );
      for (const allyShip of allyShips) {
        const alreadyVisible =
          visibility.detected.some((s) => s.id === allyShip.id) ||
          visibility.spotted.some((s) => s.id === allyShip.id);
        if (!alreadyVisible) {
          visibility.detected.push({
            ...allyShip,
            design: allShipDesigns.find((d) => d.id === allyShip.design_id),
            star_id:
              allyShip.location_type === 'planet'
                ? (planetsById.get(allyShip.location_id)?.star_id ?? null)
                : allyShip.location_type === 'star'
                  ? allyShip.location_id
                  : null,
          });

          // For alliance, also expand explored planets/stars with ally's knowledge
          if (treatySharesAllVisibility(treaty.treatyType)) {
            const allyStarIds = await ExploredStarsRepo.getByPlayer(allyId);
            for (const starId of allyStarIds) {
              if (!exploredStarIds.has(starId)) {
                exploredStarIds.add(starId);
                // Add planets at this star to explored
                for (const np of allNonOwnedPlanets) {
                  if (np.star_id === starId && !exploredWithStats[np.id]) {
                    // Will be added below
                  }
                }
              }
            }
          }
        }
      }
    }
  }

  // Build ship build queues keyed by star_id (combined across all owned planets at each star)
  const ownedStarIds = [...new Set(ownedPlanets.map((p) => p.star_id))];
  const shipBuildQueues: Record<string, import('@mooo/shared').ShipBuildQueueItem[]> = {};
  for (const starId of ownedStarIds) {
    const items = await ShipBuildQueueRepo.getByStar(starId, currentPlayerId);
    if (items.length > 0) {
      shipBuildQueues[String(starId)] = items;
    }
  }

  // ── Build research state ──────────────────────────────────────────────────
  const [currentLevels, researchAllocation, researchProgress] = await Promise.all([
    PlayerResearchAllocationRepo.getCurrentTechLevels(currentPlayerId),
    PlayerResearchAllocationRepo.getPlayerAllocation(currentPlayerId),
    PlayerResearchAllocationRepo.getPlayerProgress(currentPlayerId),
  ]);

  // Build max levels per category from researched techs
  const maxLevels: PlayerMaxTechLevels = {
    industry: 0,
    research: 0,
    defense: 0,
    planetology: 0,
    propulsion: 0,
  };
  for (const techId of researchedTechIds) {
    const t = allTechsResolved.find((x) => x.id === techId);
    if (t) {
      maxLevels[t.category] = Math.max(maxLevels[t.category], t.level);
    }
  }

  const visibleTechIds = computeVisibleTechIds(allTechsResolved, maxLevels);
  const visibleTechs = allTechsResolved.filter((t) => visibleTechIds.has(t.id));

  // Build category techs grouped by level
  const categoryTechs: Record<TechCategory, CategoryLevelTechs[]> = {
    industry: [],
    research: [],
    defense: [],
    planetology: [],
    propulsion: [],
  };
  for (const cat of TECH_CATEGORIES as TechCategory[]) {
    const catTechs = visibleTechs.filter((t) => t.category === cat);
    const levels = Array.from(new Set(catTechs.map((t) => t.level))).sort((a, b) => a - b);
    categoryTechs[cat] = levels.map((lvl) => {
      const lvlTechs = catTechs.filter((t) => t.level === lvl);
      return {
        level: lvl,
        cost: getCategoryLevelCost(allTechsResolved, cat, lvl),
        techs: lvlTechs,
      };
    });
  }

  const researchState: ApiResearchState = {
    points: currentPlayer.research_points,
    researchPerTurn,
    allocation: researchAllocation,
    progress: researchProgress,
    currentLevels,
    maxLevels,
    researchedTechIds,
    researchedTechNames,
    visibleTechs,
    categoryTechs: categoryTechs as unknown as Record<string, CategoryLevelTechs[]>,
    completedTechs,
  };

  const tradePairs = [...playerTreaties.entries()]
    .filter(([, treaty]) => treaty.tradeActive)
    .map(([opponentId]) => ({
      player1Id: Math.min(currentPlayerId, opponentId),
      player2Id: Math.max(currentPlayerId, opponentId),
    }));
  const tradePartnerIds = tradePairs.map((pair) =>
    pair.player1Id === currentPlayerId ? pair.player2Id : pair.player1Id
  );
  const tradePartners = await Promise.all(tradePartnerIds.map((id) => PlayersRepo.getById(id)));
  const tradePlayers = [
    currentPlayer,
    ...tradePartners.filter((p): p is NonNullable<typeof p> => !!p),
  ];
  const tradeTechBonuses = new Map<number, Record<string, number>>([
    [currentPlayerId, techBonuses],
  ]);
  await Promise.all(
    tradePartners
      .filter((partner): partner is NonNullable<typeof partner> => !!partner)
      .map(async (partner) => {
        const techIds = await PlayerTechsRepo.getPlayerTechs(partner.id);
        tradeTechBonuses.set(
          partner.id,
          computeTechBonuses(allTechsResolved.filter((tech) => techIds.includes(tech.id)))
        );
      })
  );
  const tradeIncome = computeTradeIncome(
    allPlanets,
    tradePlayers,
    stars,
    tradePairs,
    planetSpecials,
    tradeTechBonuses
  );
  const tradeIncomeByPlanet = Object.fromEntries(tradeIncome.byPlanet.get(currentPlayerId) ?? []);

  // ── Compute diplomatic states per opponent ────────────────────────────────
  // Group battle results to find which opponents engaged the current player,
  // then compute diplomatic state for each contact.
  // Only space battles (BattleResult) factor into diplomatic state;
  // ground battles (GroundBattleResult) indicate planet losses.
  const spaceBattles = battles.filter(
    (b) => !('battleType' in b) || b.battleType !== 'ground'
  ) as BattleResult[];

  // Load current player's persisted diplomatic entries (standing + techs shared)
  const persistedEntries = await DiplomaticStatesRepo.getAllEntries(currentPlayerId);

  // Load active tribute agreements involving the current player (as payer or recipient)
  const tributeMap = await TributesRepo.getForPlayer(currentPlayerId);
  // Build map keyed by opponent ID for easy lookup during diplomatic state assembly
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

  // Track which opponents the player has encountered in space battles
  // (i.e., ships seen/detected at a shared star system = diplomatic contact)
  // Also include historically encountered opponents from persisted states,
  // so diplomatic states survive across turns with no combat.
  const opponentEncountered = new Set<number>();
  // Start with historically encountered opponents (persisted states exist = previous contact)
  for (const oppId of persistedEntries.keys()) {
    opponentEncountered.add(oppId);
  }
  for (const battle of spaceBattles) {
    if (battle.attackerOwnerId === currentPlayerId && battle.defenderOwnerId !== 0) {
      opponentEncountered.add(battle.defenderOwnerId);
    }
    if (battle.defenderOwnerId === currentPlayerId && battle.attackerOwnerId !== 0) {
      opponentEncountered.add(battle.attackerOwnerId);
    }
  }
  // Add owners of detected and spotted ships — detection establishes contact too
  for (const ship of visibility.detected) {
    if (ship.owner_id !== currentPlayerId) {
      opponentEncountered.add(ship.owner_id);
    }
  }
  for (const ship of visibility.spotted) {
    if (ship.owner_id !== currentPlayerId) {
      opponentEncountered.add(ship.owner_id);
    }
  }

  const diplomaticStates: ApiDiplomaticState[] = [];
  const oppIds = Object.keys(playerData.opponents)
    .map(Number)
    .filter((id) => opponentEncountered.has(id));

  // Fetch all encountered opponents' tech IDs and standing toward player in parallel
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

  for (const oppId of oppIds) {
    const entry = persistedEntries.get(oppId);
    const standing = opponentStandingMap.get(oppId) ?? 0;
    const treatyType = treatiesByOpponent.get(oppId)?.treatyType;
    // State is derived from standing, but overridden by active treaty (e.g., war treaty forces 'war')
    const derivedState: ApiDiplomaticState['state'] =
      treatyType === 'war' ? 'war' : stateFromStanding(standing);

    diplomaticStates.push({
      opponentId: oppId,
      standing,
      state: derivedState,
      techsShared: entry?.techsShared ?? [],
      opponentTechIds: opponentTechMap.get(oppId) ?? [],
      activeTribute: activeTributesByOpponent.get(oppId),
      treaty: treatyType,
      tradeActive: playerTreaties.get(oppId)?.tradeActive ?? false,
      partnerTradeIncome: tradeIncome.byPartner.get(oppId)?.get(currentPlayerId) ?? 0,
      lastProposalTurn: treatiesByOpponent.get(oppId)?.lastProposalTurn,
    });
  }

  return {
    message: 'success',
    turn: currentPlayer.turn,
    gameOver: victory.gameOver,
    victoryType: victory.victoryType,
    winner: victory.winner,
    stars,
    planets: {
      owned: ownedWithStats,
      explored: exploredWithStats,
    },
    tradeIncomeByPlanet,
    players: playerData,
    ships: {
      own: visibility.own,
      detected: visibility.detected,
      spotted: visibility.spotted,
    },
    research: researchState,
    diplomaticStates,
    battles,
    treatyBreakEvents,
    config: {
      species,
      speciesFtlSpeeds,
      planetSpecials,
      starTypes,
      shipDesigns: playerShipDesigns,
      shipBuildQueues,
      hullSizes,
      shipComponents,
      allShipComponents,
      planetEnvironments,
      planetSizes,
      techBonuses,
      galaxyScale,
      fleets: playerFleets,
    },
  };
}
