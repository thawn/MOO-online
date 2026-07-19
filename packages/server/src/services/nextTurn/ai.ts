import { PlayersRepo } from '../../db/repositories/PlayersRepo.js';
import { PlanetsRepo } from '../../db/repositories/PlanetsRepo.js';
import { ShipsRepo } from '../../db/repositories/ShipsRepo.js';
import { ShipDesignsRepo } from '../../db/repositories/ShipDesignsRepo.js';
import { ShipBuildQueueRepo } from '../../db/repositories/ShipBuildQueueRepo.js';
import { BattleResultsRepo } from '../../db/repositories/BattleResultsRepo.js';
import { ExploredStarsRepo } from '../../db/repositories/ExploredStarsRepo.js';
import { PlayerTechsRepo } from '../../db/repositories/PlayerTechsRepo.js';
import { PlayerResearchAllocationRepo } from '../../db/repositories/PlayerResearchAllocationRepo.js';
import { GameConfigRepo } from '../../db/repositories/GameConfigRepo.js';
import { DiplomaticStatesRepo } from '../../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../../db/repositories/TreatiesRepo.js';
import { resolveStrategy } from '../../ai/strategies.js';
import { applyAiActions } from '../../ai/applier.js';
import {
  calculatePlanetStats,
  calculateResearchOutput,
  computeTechBonuses,
  computeVisibleShips,
  computeVisibleTechIds,
  stateFromStanding,
} from '@mooo/shared';
import type { Player, Planet, BattleReport, ShipDesign, Tech } from '@mooo/shared';
import type { AiGameState } from '@mooo/ai';
import type { SharedConfig, PlayerTechData } from './types.js';

/**
 * Build the AI game state snapshot for a single AI player.
 */
async function buildAiGameState(
  aiPlayer: Player,
  sharedConfig: SharedConfig,
  playerTechData: Map<number, PlayerTechData>,
  prevBattlesByOwnerId: Map<number, BattleReport[]>,
  allPlanets: Planet[]
): Promise<AiGameState> {
  const techBonusesMap = playerTechData.get(aiPlayer.id);
  const techBonuses = techBonusesMap
    ? techBonusesMap.techBonuses
    : (() => {
        const techIds = playerTechData.get(aiPlayer.id)?.techIds ?? [];
        return computeTechBonuses(sharedConfig.allTechs.filter((t) => techIds.includes(t.id)));
      })();

  const aiPlanets = await PlanetsRepo.getByOwner(aiPlayer.id);
  const aiNonOwnedPlanets = await PlanetsRepo.getNotOwnedBy(aiPlayer.id);
  const aiShips = await ShipsRepo.getByOwner(aiPlayer.id);
  const allShips = await ShipsRepo.getAll();

  // Compute stars visible to this AI player from owned planets + ship positions
  const aiVisibleStarIds = new Set<number>(aiPlanets.map((p) => p.star_id));
  for (const ship of aiShips) {
    if (ship.location_type === 'star') aiVisibleStarIds.add(ship.location_id);
    else if (ship.location_type === 'planet') {
      const planet = allPlanets.find((pl) => pl.id === ship.location_id);
      if (planet) aiVisibleStarIds.add(planet.star_id);
    } else if (ship.location_type === 'transit') {
      aiVisibleStarIds.add(ship.location_id);
    }
  }
  await ExploredStarsRepo.markExplored(aiPlayer.id, [...aiVisibleStarIds]);

  const exploredStarIds = await ExploredStarsRepo.getByPlayer(aiPlayer.id);

  const aiPlanetsMap: AiGameState['planets'] = {};
  for (const p of aiPlanets) {
    const stats = calculatePlanetStats(p, aiPlayer, sharedConfig.planetSpecials);
    aiPlanetsMap[String(p.id)] = { ...p, stats };
  }
  const aiExploredMap: AiGameState['exploredPlanets'] = {};
  for (const p of aiNonOwnedPlanets) {
    if (exploredStarIds.includes(p.star_id)) {
      const stats = calculatePlanetStats(p, aiPlayer, sharedConfig.planetSpecials);
      aiExploredMap[String(p.id)] = { ...p, stats };
    }
  }

  const opponents = await PlayersRepo.getOpponents(aiPlayer.id);

  const [aiDesigns, aiPlayerTechsArr, aiHullSizes, aiComponents, aiCurrentLevels, aiProgress] =
    await Promise.all([
      ShipDesignsRepo.getForPlayer(aiPlayer.id),
      PlayerTechsRepo.getPlayerTechs(aiPlayer.id),
      GameConfigRepo.getHullSizes(),
      GameConfigRepo.getShipComponents(),
      PlayerResearchAllocationRepo.getCurrentTechLevels(aiPlayer.id),
      PlayerResearchAllocationRepo.getPlayerProgress(aiPlayer.id),
    ]);
  const aiAllocation = await PlayerResearchAllocationRepo.getPlayerAllocation(aiPlayer.id);
  const aiPlayerTechs = playerTechData.get(aiPlayer.id)?.techIds ?? aiPlayerTechsArr;

  let aiResearchPerTurn = 0;
  for (const p of aiPlanets) {
    aiResearchPerTurn += calculateResearchOutput(
      p,
      aiPlayer,
      sharedConfig.planetSpecials,
      techBonuses
    );
  }

  // Build max levels per category from researched techs
  const aiMaxLevels = { industry: 0, research: 0, defense: 0, planetology: 0, propulsion: 0 };
  for (const techId of aiPlayerTechs) {
    const t = sharedConfig.allTechs.find((x: Tech) => x.id === techId);
    if (t) {
      aiMaxLevels[t.category] = Math.max(aiMaxLevels[t.category], t.level);
    }
  }

  const visibleIds = computeVisibleTechIds(sharedConfig.allTechs, aiMaxLevels);
  const visibleTechList = sharedConfig.allTechs.filter((t) => visibleIds.has(t.id));

  // Build category techs grouped by level
  const aiCategoryTechs: Record<string, Array<{ level: number; cost: number; techs: Tech[] }>> = {};
  for (const cat of ['industry', 'research', 'defense', 'planetology', 'propulsion']) {
    const catTechs = visibleTechList.filter((t) => t.category === cat);
    const levels = Array.from(new Set(catTechs.map((t) => t.level))).sort((a, b) => a - b);
    aiCategoryTechs[cat] = levels.map((lvl) => {
      const lvlTechs = catTechs.filter((t) => t.level === lvl);
      return { level: lvl, cost: lvlTechs.reduce((s, t) => s + t.cost, 0), techs: lvlTechs };
    });
  }

  const aiBuildQueues: AiGameState['shipBuildQueues'] = {};
  const aiOwnedStarIds = [...new Set(aiPlanets.map((p) => p.star_id))];
  for (const starId of aiOwnedStarIds) {
    const items = await ShipBuildQueueRepo.getByStar(starId, aiPlayer.id);
    if (items.length > 0) {
      aiBuildQueues[String(starId)] = items;
    }
  }

  const aiBattleResults = prevBattlesByOwnerId.get(aiPlayer.id) ?? [];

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

  const designsById = new Map<number, ShipDesign | undefined>(
    allShips.map((s) => [s.id, aiDesigns.find((d: ShipDesign) => d.id === s.design_id)])
  );
  const allPlanetsById = new Map(allPlanets.map((p) => [p.id, p]));
  const enrichedAll = allShips.map((s) => ({
    ...s,
    design: designsById.get(s.id),
    star_id:
      s.location_type === 'planet'
        ? (allPlanetsById.get(s.location_id)?.star_id ?? null)
        : s.location_type === 'star'
          ? s.location_id
          : null,
  }));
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
    opponents: Object.fromEntries(opponents.map((o) => [o.id, o])),
    stars: sharedConfig.stars,
    planets: aiPlanetsMap,
    exploredPlanets: aiExploredMap,
    ships: aiShips.map((s) => ({
      ...s,
      design: aiDesigns.find((d: ShipDesign) => d.id === s.design_id),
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
      researchedTechNames: visibleTechList
        .filter((t) => aiPlayerTechs.includes(t.id))
        .map((t) => t.name),
      visibleTechs: visibleTechList,
      categoryTechs: aiCategoryTechs,
      completedTechs: [],
    },
    shipDesigns: aiDesigns,
    shipBuildQueues: aiBuildQueues,
    hullSizes: aiHullSizes,
    shipComponents: aiComponents,
    planetSpecials: sharedConfig.planetSpecials,
    starTypes: sharedConfig.starTypes,
    warState: aiWarStateResolved,
    battleResults: aiBattleResults as any,
    lastTurnPlanetsLost,
    diplomaticStates: await buildDiplomaticStates(aiPlayer.id),
  };
}

/**
 * Build diplomatic states from DB for the AI.
 */
async function buildDiplomaticStates(playerId: number): Promise<AiGameState['diplomaticStates']> {
  const diploEntries = await DiplomaticStatesRepo.getAllEntries(playerId);
  const treaties = await TreatiesRepo.getPlayerTreaties(playerId);
  const diplomaticStates: AiGameState['diplomaticStates'] = [];
  for (const [opponentId, _entry] of diploEntries) {
    const treaty = treaties.get(opponentId);
    const { standing, previousStanding } = await DiplomaticStatesRepo.getStandingPair(
      opponentId,
      playerId
    );
    diplomaticStates.push({
      opponentId,
      standing,
      previousStanding,
      treaty: treaty?.treatyType,
      lastProposalTurn: treaty?.lastProposalTurn,
      lastStandingImprovedTurn: treaty?.lastStandingImprovedTurn,
    });
  }
  return diplomaticStates;
}

/**
 * Run AI turns for all non-current players.
 * Loads previous battle results, clears them, builds state, runs strategy, applies actions.
 */
export async function runAiTurns(
  players: Player[],
  currentPlayer: number,
  sharedConfig: SharedConfig,
  playerTechData: Map<number, PlayerTechData>
): Promise<void> {
  const aiPlayers = players.filter((p) => p.id !== currentPlayer);

  // Load previous battle results before clearing for AI war state computation
  const prevBattlesByOwnerId = new Map<number, BattleReport[]>();
  for (const aiPlayer of aiPlayers) {
    const rows = await BattleResultsRepo.getForPlayer(aiPlayer.id);
    prevBattlesByOwnerId.set(
      aiPlayer.id,
      rows.map((r) => JSON.parse(r.json_blob) as BattleReport)
    );
  }

  // Clear old battle results so only battles from this turn appear
  await BattleResultsRepo.clearAll();

  const allPlanets = await PlanetsRepo.getAll();

  for (const aiPlayer of aiPlayers) {
    try {
      const aiGameState = await buildAiGameState(
        aiPlayer,
        sharedConfig,
        playerTechData,
        prevBattlesByOwnerId,
        allPlanets
      );
      const strategy = resolveStrategy(aiPlayer.id);
      const aiActions = await strategy.chooseActions(aiGameState);
      if (aiActions.length > 0) {
        await applyAiActions(aiPlayer.id, aiActions);
      }
    } catch {
      // Silently skip AI errors — don't break the turn
    }
  }
}
