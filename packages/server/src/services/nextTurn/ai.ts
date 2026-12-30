import { PlanetsRepo } from '../../db/repositories/PlanetsRepo.js';
import { ShipsRepo } from '../../db/repositories/ShipsRepo.js';
import { ShipDesignsRepo } from '../../db/repositories/ShipDesignsRepo.js';
import { ShipBuildQueueRepo } from '../../db/repositories/ShipBuildQueueRepo.js';
import { BattleResultsRepo } from '../../db/repositories/BattleResultsRepo.js';
import { ExploredStarsRepo } from '../../db/repositories/ExploredStarsRepo.js';
import { PlayerTechsRepo } from '../../db/repositories/PlayerTechsRepo.js';
import { PlayerResearchAllocationRepo } from '../../db/repositories/PlayerResearchAllocationRepo.js';
import { DiplomaticStatesRepo } from '../../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../../db/repositories/TreatiesRepo.js';
import { PendingTreatyOffersRepo } from '../../db/repositories/PendingTreatyOffersRepo.js';
import { AiDiplomaticIntentsRepo } from '../../db/repositories/AiDiplomaticIntentsRepo.js';
import { AiAttackCampaignsRepo } from '../../db/repositories/AiAttackCampaignsRepo.js';
import { buildSweetenerBundle, totalSweetenerCapacity } from '../treatyNegotiation.js';
import { resolveStrategy } from '../../ai/strategies.js';
import { resolveAiConfigForPlayer } from '../../ai/config.js';
import { applyAiAction } from '../../ai/applier.js';
import {
  calculatePlanetStats,
  calculateResearchOutput,
  computeTechBonuses,
  computeTotalCreditGeneration,
  computeTradeIncome,
  computeVisibleShips,
  computeVisibleTechIds,
  getCategoryLevelCost,
  stateFromStanding,
  getTreatyBreakingPenalty,
  clampStanding,
  round2,
  parseAttackTargets,
  TECH_CATEGORIES,
} from '@mooo/shared';
import type {
  Player,
  Planet,
  Ship,
  BattleReport,
  Tech,
  TechCategory,
  TreatyBreakEvent,
  TreatyBreakReason,
} from '@mooo/shared';
import { advanceDiplomaticIntents, reconcileAttackCampaigns } from '@mooo/ai';
import type { AiGameState, AiAction, AiConfig, AiOpponent } from '@mooo/ai';
import type { SharedConfig, PlayerTechData } from './types.js';
import type { ServiceResult } from '../types.js';
import { enrichShips } from '../shipView.js';
import { recordExplorationForPlayer } from '../exploration.js';
import { selectAiPlayers } from './aiSelection.js';

/**
 * Build the AI game state snapshot for a single AI player.
 */
export async function buildAiGameState(
  aiPlayer: Player,
  sharedConfig: SharedConfig,
  playerTechData: Map<number, PlayerTechData>,
  prevBattlesByOwnerId: Map<number, BattleReport[]>,
  allPlanets: Planet[],
  allPlayers: Player[]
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

  await recordExplorationForPlayer(aiPlayer.id, {
    planets: allPlanets,
    ships: allShips,
  });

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
  const aiMaxLevels = {
    industry: 0,
    research: 0,
    defense: 0,
    planetology: 0,
    propulsion: 0,
    sociology: 0,
  };
  for (const techId of aiPlayerTechs) {
    const t = sharedConfig.allTechs.find((x: Tech) => x.id === techId);
    if (t) {
      aiMaxLevels[t.category] = Math.max(aiMaxLevels[t.category] ?? 0, t.level);
    }
  }

  const visibleIds = computeVisibleTechIds(sharedConfig.allTechs, aiMaxLevels);
  const visibleTechList = sharedConfig.allTechs.filter((t) => visibleIds.has(t.id));

  // Build category techs grouped by level
  const aiCategoryTechs: Record<
    TechCategory,
    Array<{ level: number; cost: number; techs: Tech[] }>
  > = {
    industry: [],
    research: [],
    defense: [],
    planetology: [],
    propulsion: [],
    sociology: [],
  };
  for (const cat of TECH_CATEGORIES) {
    const catTechs = visibleTechList.filter((t) => t.category === cat);
    const levels = Array.from(new Set(catTechs.map((t) => t.level))).sort((a, b) => a - b);
    aiCategoryTechs[cat] = levels.map((lvl) => {
      const lvlTechs = catTechs.filter((t) => t.level === lvl);
      return {
        level: lvl,
        cost: getCategoryLevelCost(sharedConfig.allTechs, cat, lvl),
        techs: lvlTechs,
      };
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
  const aiCreditIncomePerTurn = computeTotalCreditGeneration(
    aiPlanets,
    aiPlayer,
    sharedConfig.planetSpecials,
    techBonuses
  );
  const aiTreaties = await TreatiesRepo.getPlayerTreaties(aiPlayer.id);
  const tradePairs = [...aiTreaties.entries()]
    .filter(([, treaty]) => treaty.tradeActive)
    .map(([opponentId]) => ({
      player1Id: Math.min(aiPlayer.id, opponentId),
      player2Id: Math.max(aiPlayer.id, opponentId),
    }));
  const techBonusesByPlayer = new Map(
    allPlayers.map((player) => [player.id, playerTechData.get(player.id)?.techBonuses ?? {}])
  );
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

/**
 * Run AI turns for all non-current players.
 * Loads previous battle results, clears them, builds state, runs strategy, applies actions.
 * Returns treaty break events when an AI breaks a treaty with the current player.
 */
export interface RunAiTurnsOptions {
  /** Run AI for every player, including currentPlayer (trainer mode). */
  allAi?: boolean;
  /** Explicit per-player config override (trainer mode). */
  configForPlayer?: (player: Player) => AiConfig;
  /** Optional observer for applied AI actions (trainer metrics). */
  onAiActionApplied?: (
    playerId: number,
    action: AiAction,
    result: ServiceResult<unknown> | null
  ) => void;
}

export interface PlannedAiTurn {
  aiPlayer: Player;
  actions: AiAction[];
  prevBattlesByOwnerId: Map<number, BattleReport[]>;
}

/** Advance and persist persistent AI diplomatic postures before planning actions. */
async function updateDiplomaticIntents(state: AiGameState, config: AiConfig): Promise<void> {
  const updates = advanceDiplomaticIntents(state, config);
  for (const update of updates) {
    await AiDiplomaticIntentsRepo.upsert({
      playerId: state.player.id,
      opponentId: update.opponentId,
      posture: update.posture,
      pendingPosture: update.pendingPosture,
      pendingPostureTurns: update.pendingPostureTurns,
      postureChangedTurn: update.postureChangedTurn,
    });
    const dip = state.diplomaticStates.find((d) => d.opponentId === update.opponentId);
    if (dip) {
      dip.posture = update.posture;
      dip.pendingPosture = update.pendingPosture;
      dip.pendingPostureTurns = update.pendingPostureTurns;
      dip.postureChangedTurn = update.postureChangedTurn;
    }
  }
}

/** Reconcile and persist AI attack campaign lifecycles before strategy planning. */
async function updateAttackCampaigns(state: AiGameState, config: AiConfig): Promise<void> {
  const updates = reconcileAttackCampaigns(state, config);
  for (const update of updates) {
    await AiAttackCampaignsRepo.upsert({
      playerId: state.player.id,
      ...update.campaign,
    });
    if (!state.attackCampaigns) state.attackCampaigns = [];
    const index = state.attackCampaigns.findIndex(
      (campaign) => campaign.opponentId === update.opponentId
    );
    if (index >= 0) state.attackCampaigns[index] = update.campaign;
    else state.attackCampaigns.push(update.campaign);
  }
}

/**
 * Build AI states and choose actions without applying them.
 * Allows a turn to pause on AI treaty proposals before any state changes.
 */
export async function planAiTurns(
  players: Player[],
  currentPlayer: number,
  sharedConfig: SharedConfig,
  playerTechData: Map<number, PlayerTechData>,
  options: RunAiTurnsOptions = {}
): Promise<PlannedAiTurn[]> {
  const aiPlayers = selectAiPlayers(players, options.allAi ?? false);

  // Load previous battle results before clearing for AI war state computation
  const prevBattlesByOwnerId = new Map<number, BattleReport[]>();
  for (const aiPlayer of aiPlayers) {
    const rows = await BattleResultsRepo.getForPlayer(aiPlayer.id);
    prevBattlesByOwnerId.set(
      aiPlayer.id,
      rows.map((r) => JSON.parse(r.json_blob) as BattleReport)
    );
  }

  const allPlanets = await PlanetsRepo.getAll();
  const plans: PlannedAiTurn[] = [];
  const plannedDesignNames: string[] = [];

  for (const aiPlayer of aiPlayers) {
    try {
      const aiGameState = await buildAiGameState(
        aiPlayer,
        sharedConfig,
        playerTechData,
        prevBattlesByOwnerId,
        allPlanets,
        players
      );
      if (plannedDesignNames.length > 0) {
        aiGameState.galaxyShipDesignNames = [
          ...new Set([...(aiGameState.galaxyShipDesignNames ?? []), ...plannedDesignNames]),
        ];
      }
      const aiConfig = options.configForPlayer?.(aiPlayer) ?? resolveAiConfigForPlayer(aiPlayer);
      await updateDiplomaticIntents(aiGameState, aiConfig);
      await updateAttackCampaigns(aiGameState, aiConfig);
      const strategy = resolveStrategy(aiPlayer, aiConfig);
      const aiActions = await strategy.chooseActions(aiGameState);
      for (const action of aiActions) {
        if (action.type === 'createShipDesign') plannedDesignNames.push(action.name);
      }
      if (aiActions.length > 0) {
        plans.push({ aiPlayer, actions: aiActions, prevBattlesByOwnerId });
      }
    } catch {
      // Silently skip AI errors — don't break the turn
    }
  }

  return plans;
}

/**
 * Intercept AI treaty offers to the human player and persist them as pending.
 * Non-war offers targeting the human are removed from the plans so they cannot
 * be applied unilaterally. Returns the number of newly created pending offers.
 */
export async function stagePendingTreatyOffers(
  plans: PlannedAiTurn[],
  players: Player[],
  currentPlayerId: number,
  allAi: boolean
): Promise<number> {
  const recipient = players.find((p) => p.id === currentPlayerId);
  const canPrompt = !allAi && recipient?.ai_difficulty === 'human';
  if (!canPrompt) return 0;

  const currentTurn = recipient.turn ?? 0;
  const existing = (await PendingTreatyOffersRepo.getAll()).filter(
    (row) => row.turnNumber === currentTurn
  );
  const seenPairs = new Set(existing.map((row) => `${row.proposerId}:${row.recipientId}`));
  let created = 0;

  for (const plan of plans) {
    const remainingActions: AiAction[] = [];
    for (const action of plan.actions) {
      if (action.type === 'offerTreaty' && action.opponentId === currentPlayerId) {
        const pairKey = `${plan.aiPlayer.id}:${currentPlayerId}`;
        if (!seenPairs.has(pairKey)) {
          const sweeteners =
            action.treatyType === 'war'
              ? { credits: 0, techIds: [], planetIds: [] }
              : (await buildSweetenerBundle(plan.aiPlayer.id, currentPlayerId, action.treatyType))
                  .sweeteners;
          await PendingTreatyOffersRepo.create(
            plan.aiPlayer.id,
            currentPlayerId,
            action.treatyType,
            currentTurn,
            sweeteners
          );
          if (action.treatyType === 'war' && action.attackTargets?.length) {
            const existingCampaign = await AiAttackCampaignsRepo.get(
              plan.aiPlayer.id,
              currentPlayerId
            );
            await AiAttackCampaignsRepo.upsert({
              playerId: plan.aiPlayer.id,
              opponentId: currentPlayerId,
              targetPlanets: action.attackTargets,
              status: 'pending',
              capturedInitialTargets: 0,
              unwinnableTurns: 0,
              createdTurn: existingCampaign?.createdTurn ?? currentTurn,
              updatedTurn: currentTurn,
              abandonedTurn: 0,
              abandonReason: '',
            });
          }
          await TreatiesRepo.setLastProposalTurn(
            plan.aiPlayer.id,
            currentPlayerId,
            currentTurn + 1
          );
          seenPairs.add(pairKey);
          created++;
        }
        continue;
      }
      remainingActions.push(action);
    }
    plan.actions = remainingActions;
  }

  return created;
}

/** Apply previously planned AI actions and capture treaty break events. */
export async function applyPlannedAiTurns(
  plans: PlannedAiTurn[],
  currentPlayerId: number,
  options: RunAiTurnsOptions = {}
): Promise<TreatyBreakEvent[]> {
  // Clear old battle results so only battles from this turn appear
  await BattleResultsRepo.clearAll();

  const treatyBreakEvents: TreatyBreakEvent[] = [];
  for (const plan of plans) {
    if (plan.actions.length === 0) continue;
    const events = await applyAiActions(
      plan.aiPlayer.id,
      plan.aiPlayer,
      plan.actions,
      currentPlayerId,
      plan.prevBattlesByOwnerId,
      options.onAiActionApplied
    );
    treatyBreakEvents.push(...events);
  }
  return treatyBreakEvents;
}

export async function runAiTurns(
  players: Player[],
  currentPlayer: number,
  sharedConfig: SharedConfig,
  playerTechData: Map<number, PlayerTechData>,
  options: RunAiTurnsOptions = {}
): Promise<TreatyBreakEvent[]> {
  const plans = await planAiTurns(players, currentPlayer, sharedConfig, playerTechData, options);
  return applyPlannedAiTurns(plans, currentPlayer, options);
}

/** Apply a batch of AI actions, capturing treaty break events against the current player. */
async function applyAiActions(
  aiPlayerId: number,
  aiPlayer: Player,
  actions: AiAction[],
  currentPlayerId: number,
  prevBattlesByOwnerId: Map<number, BattleReport[]>,
  onAiActionApplied?: (
    playerId: number,
    action: AiAction,
    result: ServiceResult<unknown> | null
  ) => void
): Promise<TreatyBreakEvent[]> {
  const events: TreatyBreakEvent[] = [];

  for (const action of actions) {
    if (action.type === 'breakTreaty' && action.opponentId === currentPlayerId) {
      const treatyEvent = await captureTreatyBreakEvent(
        aiPlayerId,
        aiPlayer.name,
        action.opponentId,
        prevBattlesByOwnerId
      );
      if (treatyEvent) {
        events.push(treatyEvent);
      }
    }
    const result = await applyAiAction(aiPlayerId, action);
    if (
      action.type === 'offerTreaty' &&
      action.treatyType === 'war' &&
      action.attackTargets?.length &&
      result?.ok
    ) {
      const existingCampaign = await AiAttackCampaignsRepo.get(aiPlayerId, action.opponentId);
      await AiAttackCampaignsRepo.upsert({
        playerId: aiPlayerId,
        opponentId: action.opponentId,
        targetPlanets: action.attackTargets,
        status: 'active',
        capturedInitialTargets: 0,
        unwinnableTurns: 0,
        createdTurn: existingCampaign?.createdTurn ?? 0,
        updatedTurn: existingCampaign?.updatedTurn ?? 0,
        abandonedTurn: 0,
        abandonReason: '',
      });
    }
    onAiActionApplied?.(aiPlayerId, action, result);
  }

  return events;
}

/**
 * Capture a treaty break event before the action is applied.
 * Reads treaty type and standing before the break.
 */
async function captureTreatyBreakEvent(
  aiPlayerId: number,
  aiPlayerName: string,
  opponentId: number,
  prevBattlesByOwnerId: Map<number, BattleReport[]>
): Promise<TreatyBreakEvent | null> {
  const existingTreaty = await TreatiesRepo.getPlayerTreaty(aiPlayerId, opponentId);
  if (!existingTreaty) return null;

  const { standing, previousStanding } = await DiplomaticStatesRepo.getStandingPair(
    opponentId,
    aiPlayerId
  );

  const reason = computeBreakReason(
    aiPlayerId,
    opponentId,
    standing,
    previousStanding,
    prevBattlesByOwnerId
  );

  const penalty = getTreatyBreakingPenalty(existingTreaty.treatyType);

  return {
    breakerId: aiPlayerId,
    breakerName: aiPlayerName,
    treatyType: existingTreaty.treatyType,
    standingBeforeBreak: round2(standing),
    standingAfterBreak: round2(clampStanding(standing + penalty)),
    reason,
  };
}

/** Determine why an AI broke a treaty based on battle history and standing changes. */
function computeBreakReason(
  aiPlayerId: number,
  opponentId: number,
  standing: number,
  previousStanding: number,
  prevBattlesByOwnerId: Map<number, BattleReport[]>
): TreatyBreakReason {
  const standingDelta = previousStanding !== undefined ? standing - previousStanding : 0;
  const aiBattles = prevBattlesByOwnerId.get(aiPlayerId) ?? [];

  // Check if there were battles between the AI and the opponent
  const hasBattleWithOpponent = aiBattles.some(
    (b) =>
      'attackerOwnerId' in b &&
      ((b.attackerOwnerId === aiPlayerId && b.defenderOwnerId === opponentId) ||
        (b.attackerOwnerId === opponentId && b.defenderOwnerId === aiPlayerId))
  );

  if (hasBattleWithOpponent) return 'combat';

  // If standing delta is more than what passive decay would cause (decay is ~1% of distance from 0)
  const expectedDecay = standing < 0 ? Math.abs(standing) * 0.01 : 0;
  if (standingDelta < -expectedDecay - 1) {
    // Large negative delta without direct combat — could be ally combat or other combat
    // Since the AI saw combat penalties against a third party that also affected standing,
    // check if the opponent is allied with any combatant
    // For simplicity, if there's significant combat-related penalty without direct battles,
    // we call it ally_combat if the opponent appears in any battle as a participant
    const allBattles = [...prevBattlesByOwnerId.values()].flat();
    if (
      allBattles.some((b) => 'attackerOwnerId' in b && b.defenderOwnerId === opponentId) ||
      allBattles.some((b) => 'defenderOwnerId' in b && b.attackerOwnerId === opponentId)
    ) {
      return 'ally_combat';
    }
    // Otherwise, if there was significant combat-related standing loss (not just decay), it's from combat
    if (Math.abs(standingDelta) > 5) return 'combat';
  }

  return 'standing_decay';
}
