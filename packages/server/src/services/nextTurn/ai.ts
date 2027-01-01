import { PlanetsRepo } from '../../db/repositories/PlanetsRepo.js';
import { BattleResultsRepo } from '../../db/repositories/BattleResultsRepo.js';
import { DiplomaticStatesRepo } from '../../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../../db/repositories/TreatiesRepo.js';
import { PendingTreatyOffersRepo } from '../../db/repositories/PendingTreatyOffersRepo.js';
import {
  AiDiplomaticIntentsRepo,
  type AiDiplomaticIntentRecord,
} from '../../db/repositories/AiDiplomaticIntentsRepo.js';
import {
  AiAttackCampaignsRepo,
  type AiAttackCampaignRecord,
} from '../../db/repositories/AiAttackCampaignsRepo.js';
import { ExploredStarsRepo } from '../../db/repositories/ExploredStarsRepo.js';
import { recordAiAttackCampaign } from '../aiAttackCampaigns.js';
import { buildSweetenerBundle } from '../treatyNegotiation.js';
import { resolveStrategy } from '../../ai/strategies.js';
import { resolveAiConfigForPlayer } from '../../ai/config.js';
import { applyAiAction } from '../../ai/applier.js';
import { getTreatyBreakingPenalty, clampStanding, round2 } from '@mooo/shared';
import type { Player, BattleReport, TreatyBreakEvent, TreatyBreakReason } from '@mooo/shared';
import {
  advanceDiplomaticIntents,
  createPlanningContext,
  reconcileAttackCampaigns,
} from '@mooo/ai';
import type { AiGameState, AiAction, AiConfig, AiPlanningContext } from '@mooo/ai';
import type { SharedConfig, PlayerTechData } from './types.js';
import type { ServiceResult } from '../types.js';
import { selectAiPlayers } from './aiSelection.js';
import { buildAiGameState } from './aiState.js';

export { buildAiGameState } from './aiState.js';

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
  exploredStarIds: number[];
  intentUpdates: AiDiplomaticIntentRecord[];
  campaignUpdates: AiAttackCampaignRecord[];
}

/** Advance AI diplomatic postures in memory and return deferred persistence records. */
function updateDiplomaticIntents(state: AiGameState, config: AiConfig): AiDiplomaticIntentRecord[] {
  const updates = advanceDiplomaticIntents(state, config);
  const records: AiDiplomaticIntentRecord[] = [];
  for (const update of updates) {
    records.push({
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
  return records;
}

/** Reconcile AI attack campaign lifecycles in memory and return deferred records. */
function updateAttackCampaigns(
  state: AiGameState,
  config: AiConfig,
  context: AiPlanningContext
): AiAttackCampaignRecord[] {
  const updates = reconcileAttackCampaigns(context, config);
  const records: AiAttackCampaignRecord[] = [];
  for (const update of updates) {
    records.push({ playerId: state.player.id, ...update.campaign });
    if (!state.attackCampaigns) state.attackCampaigns = [];
    const index = state.attackCampaigns.findIndex(
      (campaign) => campaign.opponentId === update.opponentId
    );
    if (index >= 0) state.attackCampaigns[index] = update.campaign;
    else state.attackCampaigns.push(update.campaign);
  }
  return records;
}

/** Persist deferred AI planning writes. Must be called inside the turn transaction. */
export async function persistPlannedAiTurnState(plans: PlannedAiTurn[]): Promise<void> {
  for (const plan of plans) {
    await ExploredStarsRepo.markExplored(plan.aiPlayer.id, plan.exploredStarIds);
    for (const intent of plan.intentUpdates) {
      await AiDiplomaticIntentsRepo.upsert(intent);
    }
    for (const campaign of plan.campaignUpdates) {
      await AiAttackCampaignsRepo.upsert(campaign);
    }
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
        players,
        { persistExploration: false }
      );
      if (plannedDesignNames.length > 0) {
        aiGameState.galaxyShipDesignNames = [
          ...new Set([...(aiGameState.galaxyShipDesignNames ?? []), ...plannedDesignNames]),
        ];
      }
      const aiConfig = options.configForPlayer?.(aiPlayer) ?? resolveAiConfigForPlayer(aiPlayer);
      const intentUpdates = updateDiplomaticIntents(aiGameState, aiConfig);
      const planningContext = createPlanningContext(aiGameState, aiConfig);
      const campaignUpdates = updateAttackCampaigns(aiGameState, aiConfig, planningContext);
      const strategy = resolveStrategy(aiPlayer, aiConfig);
      const aiActions = await strategy.chooseActions(aiGameState, planningContext);
      for (const action of aiActions) {
        if (action.type === 'createShipDesign') plannedDesignNames.push(action.name);
      }
      plans.push({
        aiPlayer,
        actions: aiActions,
        prevBattlesByOwnerId,
        exploredStarIds: aiGameState.exploredStarIds ?? [],
        intentUpdates,
        campaignUpdates,
      });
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
            const recorded = await recordAiAttackCampaign({
              proposerId: plan.aiPlayer.id,
              opponentId: currentPlayerId,
              currentTurn,
              targets: action.attackTargets,
              status: 'pending',
            });
            if (!recorded.ok) {
              console.warn(
                `[ai] failed to record pending campaign for player ${plan.aiPlayer.id}: ${recorded.message}`
              );
            }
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
