import { DiplomaticStatesRepo } from '../../db/repositories/DiplomaticStatesRepo.js';
import type {
  BattleResult,
  GroundBattleResult,
  Player,
  Planet,
  Ship,
  TradeIncome,
} from '@mooo/shared';
import type { SharedConfig } from './types.js';
import { loadTreatyMap } from '../treaties.js';
import { processTributePhase } from './diplomacy/tributes.js';
import {
  applyCombatPenalties,
  applyJointResearchStanding,
  applyPassiveDecay,
  applyTradeStanding,
} from './diplomacy/standing.js';
import {
  applyDetectionContact,
  applyShipPlanetContact,
  getCombatPairs,
} from './diplomacy/contact.js';
import { applyTreatyGoodwill } from './diplomacy/goodwill.js';

/**
 * Update diplomatic states after the turn's combat.
 * Phases: tribute processing, trade standing, passive decay, combat penalties,
 * joint-attack bonuses, detection contact, and ship-planet contact.
 */
export async function processDiplomacy(
  allBattles: (BattleResult | GroundBattleResult)[],
  players: Player[],
  allPlanets: Planet[],
  shipsAfterMovement: Ship[],
  sharedConfig: SharedConfig,
  currentPlayer: number,
  tradeIncome: TradeIncome,
  creditIncomeByPlayer: Map<number, number>,
  jointResearchByPartner?: Map<number, Map<number, number>>,
  meanNextLevelCostByPlayer?: Map<number, number>
): Promise<void> {
  await DiplomaticStatesRepo.snapshotPreviousStanding();

  const combatPairsByPlayer = getCombatPairs(allBattles);
  const currentPlayerObj = players.find((p) => p.id === currentPlayer);
  const turnNumber = (currentPlayerObj?.turn ?? 1) + 1;
  const treatyMap = await loadTreatyMap();

  await processTributePhase(players, turnNumber);
  await applyTradeStanding(tradeIncome, creditIncomeByPlayer, turnNumber);
  if (jointResearchByPartner && meanNextLevelCostByPlayer) {
    await applyJointResearchStanding(
      { byPartner: jointResearchByPartner },
      meanNextLevelCostByPlayer,
      turnNumber
    );
  }

  const entriesByPlayer = new Map<
    number,
    Awaited<ReturnType<typeof DiplomaticStatesRepo.getAllEntries>>
  >();
  await Promise.all(
    players.map(async (player) => {
      entriesByPlayer.set(player.id, await DiplomaticStatesRepo.getAllEntries(player.id));
    })
  );
  await applyPassiveDecay(players, entriesByPlayer);
  await applyTreatyGoodwill();
  await applyCombatPenalties(allBattles, players, treatyMap, creditIncomeByPlayer, turnNumber);
  await applyDetectionContact(
    players,
    allPlanets,
    shipsAfterMovement,
    sharedConfig,
    combatPairsByPlayer
  );
  await applyShipPlanetContact(players, allPlanets, shipsAfterMovement, combatPairsByPlayer);
}
