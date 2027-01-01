import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { computeMeanNextLevelCost, computeTechBonuses, computeMaxTechLevels } from '@mooo/shared';
import { PlayerTechsRepo } from '../db/repositories/PlayerTechsRepo.js';
import { loadConfigSnapshot } from './configSnapshot.js';
import type { Player, CompletedTechInfo, BattleResult, GroundBattleResult } from '@mooo/shared';
import type { AiConfig, AiAction } from '@mooo/ai';
import type { ServiceResult } from './types.js';
import type { SharedConfig as SharedConfigType, PlayerTechData } from './nextTurn/types.js';
import {
  applyPlannedAiTurns,
  persistPlannedAiTurnState,
  planAiTurns,
  stagePendingTreatyOffers,
} from './nextTurn/ai.js';
import { PendingTreatyOffersRepo } from '../db/repositories/PendingTreatyOffersRepo.js';
import { applyPlanetTurns, processResearch } from './nextTurn/planetTurn.js';
import { processCredits } from './nextTurn/credits.js';
import { processShipProduction } from './nextTurn/shipProduction.js';
import { advanceShipMovement } from './nextTurn/shipMovement.js';
import { resolveAndPersistBattles } from './nextTurn/battles.js';
import { processDiplomacy } from './nextTurn/diplomacy.js';
import { pool } from '../db/connection.js';
import { withTransaction, type PoolWithTransactions } from '../db/transaction.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';

const turnChains = new Map<number, Promise<unknown>>();

/**
 * Load shared config data once before the turn pipeline.
 */
async function loadSharedConfig(): Promise<SharedConfigType> {
  const config = await loadConfigSnapshot();
  const [stars, allDesigns] = await Promise.all([StarsRepo.getAll(), ShipDesignsRepo.getAll()]);
  return {
    planetSpecials: config.planetSpecials,
    planetEnvironments: config.planetEnvironments,
    planetSizes: config.planetSizes,
    allTechs: config.allTechs,
    hullConfigs: config.hullConfigs,
    componentConfigs: config.componentConfigs,
    starTypes: config.starTypes,
    stars,
    starsById: new Map(stars.map((s) => [s.id, s])),
    allDesigns,
    allDesignsById: new Map(allDesigns.map((d) => [d.id, d])),
  };
}

/**
 * Precompute tech bonuses and tech IDs for each player.
 */
async function loadPlayerTechData(
  players: Player[],
  allTechs: import('@mooo/shared').Tech[]
): Promise<Map<number, PlayerTechData>> {
  const playerTechData = new Map<number, PlayerTechData>();

  await Promise.all(
    players.map(async (p) => {
      const techIds = await PlayerTechsRepo.getPlayerTechs(p.id);
      const researched = allTechs.filter((t) => techIds.includes(t.id));
      const techNames = researched.map((t) => t.name);
      playerTechData.set(p.id, {
        techIds,
        techNames,
        techBonuses: computeTechBonuses(researched),
      });
    })
  );

  return playerTechData;
}

/**
 * Main orchestrator for the next turn pipeline.
 * Coordinates all game phases in sequence:
 * 1. Run AI turns for opponent players
 * 2. Apply planet turns for all players
 * 3. Process research and tech completion
 * 4. Compute credits, upkeep, emergency funding
 * 5. Process ship build queues
 * 6. Advance FTL transit
 * 7. Resolve space combat and invasions
 * 8. Persist battles
 * 9. Update diplomatic states
 * 10. Increment turn counter
 */
export interface NextTurnOptions {
  /** Run AI for all players instead of skipping currentPlayer (trainer mode). */
  allAi?: boolean;
  /** Explicit per-player config override (trainer mode). */
  aiConfigForPlayer?: (player: Player) => AiConfig;
  /** Optional observer for applied AI actions (trainer metrics). */
  onAiActionApplied?: (
    playerId: number,
    action: AiAction,
    result: ServiceResult<unknown> | null
  ) => void;
}

export interface NextTurnResult {
  paused: boolean;
  playerCompletedTechs: CompletedTechInfo[];
  battlesWithRowId: (BattleResult | GroundBattleResult)[];
  treatyBreakEvents: import('@mooo/shared').TreatyBreakEvent[];
  shipsAfterMovement: import('@mooo/shared').Ship[];
  allPlanets: import('@mooo/shared').Planet[];
  players: Player[];
}

function pausedTurnResult(players: Player[] = []): NextTurnResult {
  return {
    paused: true,
    playerCompletedTechs: [],
    battlesWithRowId: [],
    treatyBreakEvents: [],
    shipsAfterMovement: [],
    allPlanets: [],
    players,
  };
}

export async function executeNextTurn(
  currentPlayer: number,
  options: NextTurnOptions = {}
): Promise<NextTurnResult> {
  const gameId = await GameConfigRepo.getGameId();
  const previous = turnChains.get(gameId) ?? Promise.resolve();
  const run = previous.then(
    () => executeNextTurnInternal(currentPlayer, options),
    () => executeNextTurnInternal(currentPlayer, options)
  );
  const settled = run.then(
    () => undefined,
    () => undefined
  );
  turnChains.set(gameId, settled);
  void settled.finally(() => {
    if (turnChains.get(gameId) === settled) turnChains.delete(gameId);
  });
  return run;
}

async function executeNextTurnInternal(
  currentPlayer: number,
  options: NextTurnOptions = {}
): Promise<NextTurnResult> {
  // A pending offer from a previous request means turn processing is already paused.
  const existingPending = await PendingTreatyOffersRepo.getPendingForRecipient(currentPlayer);
  if (existingPending.length > 0) return pausedTurnResult();

  const players = await PlayersRepo.getAll();
  const sharedConfig = await loadSharedConfig();
  const playerTechData = await loadPlayerTechData(players, sharedConfig.allTechs);
  const popFactorMap: Record<string, number> = Object.fromEntries(
    sharedConfig.planetEnvironments.map((e) => [e.environment, e.population_factor])
  );
  const currentTurn = players.find((p) => p.id === currentPlayer)?.turn ?? 0;

  // Phase 0a: plan AI turns without mutating the database.
  const aiPlans = await planAiTurns(players, currentPlayer, sharedConfig, playerTechData, {
    allAi: options.allAi,
    configForPlayer: options.aiConfigForPlayer,
    onAiActionApplied: options.onAiActionApplied,
  });

  const outcome = await withTransaction(
    pool as unknown as PoolWithTransactions,
    async (): Promise<
      | { paused: true }
      | {
          paused: false;
          treatyBreakEvents: import('@mooo/shared').TreatyBreakEvent[];
          playerCompletedTechs: CompletedTechInfo[];
          battlesWithRowId: (BattleResult | GroundBattleResult)[];
          allPlanets: import('@mooo/shared').Planet[];
          shipsAfterMovement: import('@mooo/shared').Ship[];
        }
    > => {
      await PendingTreatyOffersRepo.deleteOlderThan(currentTurn);

      // Persist AI planning writes atomically with the turn.
      await persistPlannedAiTurnState(aiPlans);

      // Phase 0c: stage treaty offers and pause before applying turn effects.
      const createdPending = await stagePendingTreatyOffers(
        aiPlans,
        players,
        currentPlayer,
        options.allAi ?? false
      );
      if (createdPending > 0) return { paused: true };

      // Clear dispatched_this_turn flags now that the turn is actually starting.
      await ShipsRepo.clearDispatchedFlags();

      // Phase 0b: apply planned AI turns
      const treatyBreakEvents = await applyPlannedAiTurns(aiPlans, currentPlayer, {
        onAiActionApplied: options.onAiActionApplied,
      });

      // Phase 1: Planet turns
      await applyPlanetTurns(players, playerTechData, sharedConfig, popFactorMap);

      // Phase 1b: Research processing
      const { completedTechs: playerCompletedTechs, jointResearch } = await processResearch(
        players,
        currentPlayer,
        playerTechData,
        sharedConfig,
        sharedConfig.planetSpecials
      );
      const meanNextLevelCostByPlayer = new Map<number, number>();
      for (const player of players) {
        const techIds = playerTechData.get(player.id)?.techIds ?? [];
        const maxLevels = computeMaxTechLevels(sharedConfig.allTechs, techIds);
        meanNextLevelCostByPlayer.set(
          player.id,
          computeMeanNextLevelCost(sharedConfig.allTechs, maxLevels)
        );
      }

      // Phase 1c: Credits
      const { playerPpConsumedForCredits, tradeIncome, creditIncomeByPlayer } =
        await processCredits(players, sharedConfig, playerTechData);

      // Phase 2: Ship production
      await processShipProduction(
        players,
        sharedConfig,
        playerTechData,
        playerPpConsumedForCredits
      );

      // Phase 3: Ship movement
      await advanceShipMovement(players, sharedConfig);

      // Phase 4+5: Combat, invasion, orphan cleanup
      const allPlanets = await PlanetsRepo.getAll();
      const shipsAfterMovement = await ShipsRepo.getAll();

      // First resolve battles for persistence
      const { battlesWithRowId, allBattles } = await resolveAndPersistBattles(
        currentPlayer,
        players,
        allPlanets,
        sharedConfig,
        playerTechData,
        shipsAfterMovement
      );

      // Clear one-turn attack orders for ships that resolved combat (keep transit orders)
      await ShipsRepo.clearResolvedAttackTargets();
      await StarsRepo.clearResolvedPdAttackTargets();

      // Phase 6: Diplomacy
      await processDiplomacy(
        allBattles,
        players,
        allPlanets,
        shipsAfterMovement,
        sharedConfig,
        currentPlayer,
        tradeIncome,
        creditIncomeByPlayer,
        jointResearch.byPartner,
        meanNextLevelCostByPlayer
      );

      // Increment turn counter for all players
      await PlayersRepo.incrementTurnForAll();
      await PendingTreatyOffersRepo.deleteForTurn(currentTurn);

      return {
        paused: false,
        treatyBreakEvents,
        playerCompletedTechs,
        battlesWithRowId,
        allPlanets,
        shipsAfterMovement,
      };
    }
  );

  if (outcome.paused) return pausedTurnResult(players);
  const { paused: _paused, ...turnResult } = outcome;
  return {
    paused: false,
    ...turnResult,
    players,
  };
}
