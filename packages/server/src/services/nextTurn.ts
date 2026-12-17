import { PlayersRepo } from '../db/repositories/PlayersRepo.js';
import { GameConfigRepo } from '../db/repositories/GameConfigRepo.js';
import { TechRepo } from '../db/repositories/TechRepo.js';
import { ShipDesignsRepo } from '../db/repositories/ShipDesignsRepo.js';
import { StarsRepo } from '../db/repositories/StarsRepo.js';
import { ShipsRepo } from '../db/repositories/ShipsRepo.js';
import { PlanetsRepo } from '../db/repositories/PlanetsRepo.js';
import { pool } from '../db/connection.js';
import { computeTechBonuses } from '@mooo/shared';
import type { Player, CompletedTechInfo, BattleResult, GroundBattleResult } from '@mooo/shared';
import type { SharedConfig as SharedConfigType, PlayerTechData } from './nextTurn/types.js';
import { runAiTurns } from './nextTurn/ai.js';
import { applyPlanetTurns, processResearch } from './nextTurn/planetTurn.js';
import { processCredits } from './nextTurn/credits.js';
import { processShipProduction } from './nextTurn/shipProduction.js';
import { advanceShipMovement } from './nextTurn/shipMovement.js';
import { resolveAndPersistBattles } from './nextTurn/battles.js';
import { processDiplomacy } from './nextTurn/diplomacy.js';

/**
 * Load shared config data once before the turn pipeline.
 */
async function loadSharedConfig(): Promise<SharedConfigType> {
  const planetSpecials = await GameConfigRepo.getPlanetSpecialBonuses();
  const planetEnvironments = await GameConfigRepo.getPlanetEnvironments();
  const allTechs = await TechRepo.getAll();
  const [hullConfigs, componentConfigs, starTypes] = await Promise.all([
    GameConfigRepo.getHullSizes(),
    GameConfigRepo.getShipComponents(),
    GameConfigRepo.getStarTypeConfigs(),
  ]);
  const stars = await StarsRepo.getAll();
  const starsById = new Map(stars.map((s) => [s.id, s]));
  const allDesigns = await ShipDesignsRepo.getAll();
  const allDesignsById = new Map(allDesigns.map((d) => [d.id, d]));

  return {
    planetSpecials,
    planetEnvironments,
    allTechs,
    hullConfigs,
    componentConfigs,
    starTypes,
    stars,
    starsById,
    allDesigns,
    allDesignsById,
  };
}

/**
 * Precompute tech bonuses and tech IDs for each player.
 */
async function loadPlayerTechData(
  players: Player[],
  allTechs: import('@mooo/shared').Tech[]
): Promise<Map<number, PlayerTechData>> {
  const { PlayerTechsRepo } = await import('../db/repositories/PlayerTechsRepo.js');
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
export async function executeNextTurn(currentPlayer: number): Promise<{
  playerCompletedTechs: CompletedTechInfo[];
  battlesWithRowId: (BattleResult | GroundBattleResult)[];
  treatyBreakEvents: import('@mooo/shared').TreatyBreakEvent[];
  shipsAfterMovement: import('@mooo/shared').Ship[];
  allPlanets: import('@mooo/shared').Planet[];
  players: Player[];
}> {
  const players = await PlayersRepo.getAll();
  const sharedConfig = await loadSharedConfig();
  const playerTechData = await loadPlayerTechData(players, sharedConfig.allTechs);
  const popFactorMap: Record<string, number> = Object.fromEntries(
    sharedConfig.planetEnvironments.map((e) => [e.environment, e.population_factor])
  );

  // Clear dispatched_this_turn flags
  await ShipsRepo.clearDispatchedFlags();

  // Phase 0: AI turns
  const treatyBreakEvents = await runAiTurns(players, currentPlayer, sharedConfig, playerTechData);

  // Phase 1: Planet turns
  await applyPlanetTurns(players, playerTechData, sharedConfig, popFactorMap);

  // Phase 1b: Research processing
  const playerCompletedTechs = await processResearch(
    players,
    currentPlayer,
    playerTechData,
    sharedConfig,
    sharedConfig.planetSpecials
  );

  // Phase 1c: Credits
  const { playerPpConsumedForCredits, tradeIncome, creditIncomeByPlayer } = await processCredits(
    players,
    sharedConfig,
    playerTechData
  );

  // Phase 2: Ship production
  await processShipProduction(players, sharedConfig, playerTechData, playerPpConsumedForCredits);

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

  // Phase 6: Diplomacy
  await processDiplomacy(
    allBattles,
    players,
    allPlanets,
    shipsAfterMovement,
    sharedConfig,
    currentPlayer,
    tradeIncome,
    creditIncomeByPlayer
  );

  // Increment turn counter for all players
  await pool.execute('UPDATE players SET turn = turn + 1');

  return {
    playerCompletedTechs,
    battlesWithRowId,
    treatyBreakEvents,
    shipsAfterMovement,
    allPlanets,
    players,
  };
}
