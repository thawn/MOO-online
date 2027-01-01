import { PlanetsRepo } from '../../db/repositories/PlanetsRepo.js';
import { ShipsRepo } from '../../db/repositories/ShipsRepo.js';
import { ShipDesignsRepo } from '../../db/repositories/ShipDesignsRepo.js';
import { ShipBuildQueueRepo } from '../../db/repositories/ShipBuildQueueRepo.js';
import { ExploredStarsRepo } from '../../db/repositories/ExploredStarsRepo.js';
import { PlayerTechsRepo } from '../../db/repositories/PlayerTechsRepo.js';
import { PlayerResearchAllocationRepo } from '../../db/repositories/PlayerResearchAllocationRepo.js';
import { DiplomaticStatesRepo } from '../../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../../db/repositories/TreatiesRepo.js';
import { AiDiplomaticIntentsRepo } from '../../db/repositories/AiDiplomaticIntentsRepo.js';
import { AiAttackCampaignsRepo } from '../../db/repositories/AiAttackCampaignsRepo.js';
import { totalSweetenerCapacity } from '../treatyNegotiation.js';
import {
  computeEmpireResearchBreakdown,
  computeTechBonuses,
  computeTotalCreditGeneration,
  computeTradeIncome,
  computeJointResearchBonuses,
  computeVisibleShips,
  stateFromStanding,
  parseAttackTargets,
  buildResearchProjection,
} from '@mooo/shared';
import type { Player, Planet, Ship, BattleReport } from '@mooo/shared';
import type { AiGameState, AiOpponent } from '@mooo/ai';
import type { SharedConfig, PlayerTechData } from './types.js';
import { enrichShips } from '../shipView.js';
import {
  projectOwnedPlanets,
  projectPlanetsForPlayers,
  withPlanetStats,
} from '../planetProjection.js';
import { recordExplorationForPlayer, visibleStarIdsForPlayer } from '../exploration.js';
import { buildJointResearchPairs, buildTradePairs } from '../agreementInputs.js';

export async function buildAiGameState(
  aiPlayer: Player,
  sharedConfig: SharedConfig,
  playerTechData: Map<number, PlayerTechData>,
  prevBattlesByOwnerId: Map<number, BattleReport[]>,
  allPlanets: Planet[],
  allPlayers: Player[],
  options: { persistExploration?: boolean } = {}
): Promise<AiGameState> {
  const techBonusesMap = playerTechData.get(aiPlayer.id);
  const techBonuses = techBonusesMap
    ? techBonusesMap.techBonuses
    : (() => {
        const techIds = playerTechData.get(aiPlayer.id)?.techIds ?? [];
        return computeTechBonuses(sharedConfig.allTechs.filter((t) => techIds.includes(t.id)));
      })();

  const aiPlanets = projectOwnedPlanets(
    await PlanetsRepo.getByOwner(aiPlayer.id),
    aiPlayer,
    sharedConfig,
    techBonuses,
    sharedConfig.starsById
  );
  const aiNonOwnedPlanets = await PlanetsRepo.getNotOwnedBy(aiPlayer.id);
  const aiShips = await ShipsRepo.getByOwner(aiPlayer.id);
  const allShips = await ShipsRepo.getAll();

  const visibleStarIds = visibleStarIdsForPlayer(aiPlayer.id, allPlanets, allShips);
  const persistedExploredStarIds =
    options.persistExploration === false
      ? await ExploredStarsRepo.getByPlayer(aiPlayer.id)
      : (await recordExplorationForPlayer(aiPlayer.id, {
          planets: allPlanets,
          ships: allShips,
        }),
        await ExploredStarsRepo.getByPlayer(aiPlayer.id));
  const exploredStarIds =
    options.persistExploration === false
      ? [...new Set([...persistedExploredStarIds, ...visibleStarIds])]
      : persistedExploredStarIds;

  const aiPlanetsMap = withPlanetStats(
    aiPlanets,
    aiPlayer,
    sharedConfig.planetSpecials,
    techBonuses
  );
  const exploredPlanetList = aiNonOwnedPlanets.filter((p) => exploredStarIds.includes(p.star_id));
  const aiExploredMap = withPlanetStats(
    exploredPlanetList,
    aiPlayer,
    sharedConfig.planetSpecials,
    techBonuses
  );

  const opponents: Record<string, AiOpponent> = {};
  for (const opponent of allPlayers) {
    if (opponent.id === aiPlayer.id) continue;
    opponents[String(opponent.id)] = {
      ...opponent,
      techBonuses: playerTechData.get(opponent.id)?.techBonuses ?? {},
    };
  }

  const [aiDesigns, aiPlayerTechsArr, aiCurrentLevels, aiProgress] = await Promise.all([
    ShipDesignsRepo.getForPlayer(aiPlayer.id),
    PlayerTechsRepo.getPlayerTechs(aiPlayer.id),
    PlayerResearchAllocationRepo.getCurrentTechLevels(aiPlayer.id),
    PlayerResearchAllocationRepo.getPlayerProgress(aiPlayer.id),
  ]);
  const aiHullSizes = sharedConfig.hullConfigs;
  const aiComponents = sharedConfig.componentConfigs;
  const aiAllocation = await PlayerResearchAllocationRepo.getPlayerAllocation(aiPlayer.id);
  const aiPlayerTechs = playerTechData.get(aiPlayer.id)?.techIds ?? aiPlayerTechsArr;

  const aiTreaties = await TreatiesRepo.getPlayerTreaties(aiPlayer.id);
  const techBonusesByPlayer = new Map(
    allPlayers.map((player) => [player.id, playerTechData.get(player.id)?.techBonuses ?? {}])
  );
  const playersById = new Map(allPlayers.map((player) => [player.id, player]));
  const projectedAllPlanets = projectPlanetsForPlayers(
    allPlanets,
    playersById,
    techBonusesByPlayer,
    sharedConfig,
    sharedConfig.starsById
  );
  const jointPairs = buildJointResearchPairs(aiPlayer.id, aiTreaties);
  const jointResearch = computeJointResearchBonuses(
    projectedAllPlanets,
    allPlayers,
    sharedConfig.stars,
    jointPairs,
    sharedConfig.planetSpecials,
    techBonusesByPlayer
  );
  const aiResearchPerTurn = computeEmpireResearchBreakdown(
    aiPlanets,
    aiPlayer,
    sharedConfig.planetSpecials,
    techBonuses,
    jointResearch.factorByPlanet.get(aiPlayer.id)
  ).total;

  const {
    maxLevels: aiMaxLevels,
    visibleTechs: visibleTechList,
    categoryTechs: aiCategoryTechs,
    researchedTechNames: aiResearchedTechNames,
  } = buildResearchProjection(sharedConfig.allTechs, aiPlayerTechs);

  const aiBuildQueues: AiGameState['shipBuildQueues'] = {};
  const aiOwnedStarIds = [...new Set(aiPlanets.map((p) => p.star_id))];
  for (const starId of aiOwnedStarIds) {
    const items = await ShipBuildQueueRepo.getByStar(starId, aiPlayer.id);
    if (items.length > 0) {
      aiBuildQueues[String(starId)] = items;
    }
  }

  const aiBattleResults = prevBattlesByOwnerId.get(aiPlayer.id) ?? [];
  const aiCreditIncomePerTurn = computeTotalCreditGeneration(
    aiPlanets,
    aiPlayer,
    sharedConfig.planetSpecials,
    techBonuses
  );
  const tradePairs = buildTradePairs(aiPlayer.id, aiTreaties);
  const aiTradeIncome = computeTradeIncome(
    allPlanets,
    allPlayers,
    sharedConfig.stars,
    tradePairs,
    sharedConfig.planetSpecials,
    techBonusesByPlayer
  );
  const aiTradeIncomeFromPartners = aiTradeIncome.byPartner.get(aiPlayer.id);
  const tradeIncomeByOpponent: Record<string, number> = {};
  for (const [opponentId, treaty] of aiTreaties) {
    tradeIncomeByOpponent[String(opponentId)] = treaty.tradeActive
      ? (aiTradeIncomeFromPartners?.get(opponentId) ?? 0)
      : 0;
  }
  const defaultShipDesigns = await ShipDesignsRepo.getDefaultDesigns();
  const galaxyDesigns = await ShipDesignsRepo.getAll();
  const techNamesByPlayer = Object.fromEntries(
    allPlayers.map((player) => [String(player.id), playerTechData.get(player.id)?.techNames ?? []])
  );

  const lastTurnPlanetsLost = (() => {
    const lostPlanetIds = new Set<number>();
    for (const battle of aiBattleResults) {
      if ('battleType' in battle && battle.battleType === 'ground') {
        if (battle.defenderOwnerId === aiPlayer.id && battle.attackerWon) {
          lostPlanetIds.add(battle.planetId);
        }
      }
    }
    return lostPlanetIds.size;
  })();

  // Determine worst-case diplomatic state across all opponents (standing-based)
  const aiDiploEntries = await DiplomaticStatesRepo.getAllEntries(aiPlayer.id);
  const aiWarState = (async () => {
    let worst = 'peace' as 'peace' | 'alert' | 'war';
    for (const [oppId] of aiDiploEntries) {
      const standing = await DiplomaticStatesRepo.getStanding(oppId, aiPlayer.id);
      const s = stateFromStanding(standing);
      if (s === 'war') return 'war';
      if (s === 'alert' && worst !== 'war') worst = 'alert';
    }
    return worst;
  })();
  const aiWarStateResolved = await aiWarState;

  const allPlanetsById = new Map(allPlanets.map((p) => [p.id, p]));
  const enrichedAll = enrichShips(allShips, sharedConfig.allDesignsById, allPlanetsById);
  const aiDesignsById = new Map(aiDesigns.map((d) => [d.id, d]));
  const vis = computeVisibleShips(
    aiPlayer.id,
    enrichedAll,
    aiPlanets,
    allPlanets,
    sharedConfig.stars,
    aiPlayer.detection_range,
    aiPlayer.ship_detection_range
  );

  return {
    turn: aiPlayer.turn,
    player: aiPlayer,
    techBonuses,
    opponents,
    stars: sharedConfig.stars,
    planets: aiPlanetsMap,
    exploredPlanets: aiExploredMap,
    exploredStarIds,
    ships: aiShips.map((s) => ({
      ...s,
      design: aiDesignsById.get(s.design_id),
    })),
    detectedEnemyShips: vis.detected,
    spottedEnemyShips: vis.spotted,
    research: {
      points: aiPlayer.research_points,
      researchPerTurn: aiResearchPerTurn,
      allocation: aiAllocation,
      progress: aiProgress,
      currentLevels: aiCurrentLevels,
      maxLevels: aiMaxLevels,
      researchedTechIds: aiPlayerTechs,
      researchedTechNames: aiResearchedTechNames,
      visibleTechs: visibleTechList,
      categoryTechs: aiCategoryTechs,
      completedTechs: [],
    },
    shipDesigns: aiDesigns,
    shipBuildQueues: aiBuildQueues,
    hullSizes: aiHullSizes,
    shipComponents: aiComponents,
    planetEnvironments: sharedConfig.planetEnvironments,
    planetSizes: sharedConfig.planetSizes,
    planetSpecials: sharedConfig.planetSpecials,
    starTypes: sharedConfig.starTypes,
    warState: aiWarStateResolved,
    battleResults: aiBattleResults,
    lastTurnPlanetsLost,
    creditIncomePerTurn: aiCreditIncomePerTurn,
    tradeIncomeByOpponent,
    defaultShipDesigns,
    galaxyShipDesignNames: [
      ...new Set([...galaxyDesigns.map((d) => d.name), ...defaultShipDesigns.map((d) => d.name)]),
    ],
    techNamesByPlayer,
    attackCampaigns: [...(await AiAttackCampaignsRepo.getForPlayer(aiPlayer.id)).values()].map(
      ({ playerId: _playerId, ...campaign }) => campaign
    ),
    diplomaticStates: await buildDiplomaticStates(
      aiPlayer.id,
      allShips,
      allPlanets,
      sharedConfig.stars
    ),
  };
}

/**
 * Build diplomatic states from DB for the AI.
 */
async function buildDiplomaticStates(
  playerId: number,
  allShips: Ship[],
  allPlanets: Planet[],
  stars: import('@mooo/shared').Star[]
): Promise<AiGameState['diplomaticStates']> {
  const diploEntries = await DiplomaticStatesRepo.getAllEntries(playerId);
  const treaties = await TreatiesRepo.getPlayerTreaties(playerId);
  const intents = await AiDiplomaticIntentsRepo.getForPlayer(playerId);
  const diplomaticStates: AiGameState['diplomaticStates'] = [];
  const isUnderAttack = (opponentId: number): boolean => {
    for (const ship of allShips) {
      if (ship.owner_id !== opponentId) continue;
      if (parseAttackTargets(ship.attack_targets)?.includes(playerId)) return true;
    }
    for (const star of stars) {
      if (!parseAttackTargets(star.deployment_attack_targets)?.includes(playerId)) continue;
      if (allPlanets.some((p) => p.star_id === star.id && p.owner_id === opponentId)) return true;
    }
    return false;
  };
  for (const [opponentId, _entry] of diploEntries) {
    const treaty = treaties.get(opponentId);
    const intent = intents.get(opponentId);
    const { standing, previousStanding } = await DiplomaticStatesRepo.getStandingPair(
      opponentId,
      playerId
    );
    diplomaticStates.push({
      opponentId,
      standing,
      previousStanding,
      treaty: treaty?.treatyType,
      tradeActive: treaty?.tradeActive,
      jointResearchActive: treaty?.jointResearchActive,
      lastProposalTurn:
        treaty?.lastProposalTurn ?? (await TreatiesRepo.getLastProposalTurn(playerId, opponentId)),
      treatyLocked: (treaty?.goodwillTurnsRemaining ?? 0) > 0,
      sweetenerCapacity: await totalSweetenerCapacity(playerId, opponentId),
      underAttack: isUnderAttack(opponentId),
      posture: intent?.posture ?? 'neutral',
      pendingPosture: intent?.pendingPosture,
      pendingPostureTurns: intent?.pendingPostureTurns ?? 0,
      postureChangedTurn: intent?.postureChangedTurn ?? 0,
      treatyCreatedTurn: treaty?.createdTurn,
    });
  }
  return diplomaticStates;
}
