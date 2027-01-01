import { DiplomaticStatesRepo } from '../../../db/repositories/DiplomaticStatesRepo.js';
import { TreatiesRepo } from '../../../db/repositories/TreatiesRepo.js';
import {
  combatStandingPenalty,
  computePlayerPpLost,
  jointAttackBonus,
  passiveDecay,
  planetCompensationValue,
  ppToCredits,
  standingDeltaFromCredits,
  standingDeltaFromResearch,
  stateFromStanding,
} from '@mooo/shared';
import type {
  BattleResult,
  GroundBattleResult,
  Player,
  TradeIncome,
  TreatyType,
} from '@mooo/shared';
import { treatyKey } from '../../treaties.js';

export async function applyTradeStanding(
  tradeIncome: TradeIncome,
  creditIncomeByPlayer: Map<number, number>,
  turnNumber: number
): Promise<void> {
  for (const [recipientId, partnerIncomes] of tradeIncome.byPartner) {
    for (const [partnerId, amount] of partnerIncomes) {
      const delta = standingDeltaFromCredits(amount, creditIncomeByPlayer.get(recipientId) ?? 0);
      if (delta <= 0) continue;
      await DiplomaticStatesRepo.modifyStanding(recipientId, partnerId, delta);
      await TreatiesRepo.setStandingImprovedTurn(partnerId, recipientId, turnNumber);
    }
  }
}

export async function applyJointResearchStanding(
  jointResearch: {
    byPartner: Map<number, Map<number, number>>;
  },
  meanNextLevelCostByPlayer: Map<number, number>,
  turnNumber: number
): Promise<void> {
  for (const [recipientId, partnerBonuses] of jointResearch.byPartner) {
    const meanCost = meanNextLevelCostByPlayer.get(recipientId) ?? 0;
    for (const [partnerId, researchPoints] of partnerBonuses) {
      const delta = standingDeltaFromResearch(researchPoints, meanCost);
      if (delta <= 0) continue;
      await DiplomaticStatesRepo.modifyStanding(recipientId, partnerId, delta);
      await TreatiesRepo.setStandingImprovedTurn(partnerId, recipientId, turnNumber);
    }
  }
}

export async function applyPassiveDecay(
  players: Player[],
  entriesByPlayer: Map<number, Awaited<ReturnType<typeof DiplomaticStatesRepo.getAllEntries>>>
): Promise<void> {
  for (const player of players) {
    const diploEntries = entriesByPlayer.get(player.id) ?? new Map();
    for (const [oppId, entry] of diploEntries) {
      const decayed = passiveDecay(entry.standing);
      if (decayed !== entry.standing) {
        await DiplomaticStatesRepo.modifyStanding(player.id, oppId, decayed - entry.standing);
      }
    }
  }
}

function battlePlanetLossExtra(
  battle: BattleResult | GroundBattleResult,
  playerId: number,
  defenderIncome: number
): number {
  if (!('battleType' in battle && battle.battleType === 'ground')) return 0;
  if (battle.attackerOwnerId === playerId) return 0;
  if (!battle.attackerWon) return 0;
  return planetCompensationValue(
    battle.planetPopulation ?? 0,
    battle.planetMaxPopulation ?? battle.planetPopulation ?? 0,
    defenderIncome,
    battle.planetSpecial ?? 'none'
  );
}

export async function applyCombatPenalties(
  allBattles: (BattleResult | GroundBattleResult)[],
  players: Player[],
  treatyMap: Map<string, TreatyType>,
  creditIncomeByPlayer: Map<number, number>,
  turnNumber: number
): Promise<void> {
  const surrenderedPpByPair = new Map<
    string,
    { giverId: number; recipientId: number; totalPp: number }
  >();

  for (const battle of allBattles) {
    if ('battleType' in battle) continue;
    for (const ship of battle.surrenderedShips ?? []) {
      if (ship.previousOwnerId === ship.newOwnerId) continue;
      if (ship.previousOwnerId <= 0 || ship.newOwnerId <= 0) continue;
      const key = `${ship.previousOwnerId}:${ship.newOwnerId}`;
      const entry = surrenderedPpByPair.get(key) ?? {
        giverId: ship.previousOwnerId,
        recipientId: ship.newOwnerId,
        totalPp: 0,
      };
      entry.totalPp += ship.ppCost;
      surrenderedPpByPair.set(key, entry);
    }
  }

  for (const battle of allBattles) {
    const atkId = battle.attackerOwnerId;
    const defId = battle.defenderOwnerId;
    if (atkId === 0 || defId === 0) continue;

    const atkIncome = creditIncomeByPlayer.get(atkId) ?? 0;
    const defIncome = creditIncomeByPlayer.get(defId) ?? 0;
    const atkPpLost = computePlayerPpLost(battle, atkId);
    const defPpLost = computePlayerPpLost(battle, defId);
    const atkPenalty = combatStandingPenalty(atkPpLost, atkIncome);
    const defPenalty =
      combatStandingPenalty(defPpLost, defIncome) + battlePlanetLossExtra(battle, defId, defIncome);
    const warPenaltyMultiplier = treatyMap.get(treatyKey(atkId, defId)) === 'war' ? 0.5 : 1;

    if (atkPenalty > 0) {
      await DiplomaticStatesRepo.modifyStanding(atkId, defId, -(atkPenalty * warPenaltyMultiplier));
    }
    if (defPenalty > 0) {
      await DiplomaticStatesRepo.modifyStanding(defId, atkId, -(defPenalty * warPenaltyMultiplier));
    }

    const isGround = 'battleType' in battle && battle.battleType === 'ground';
    const isRealCombat = isGround || battle.rounds.length > 0;

    if (isRealCombat) {
      for (const thirdParty of players) {
        if (thirdParty.id === atkId || thirdParty.id === defId) continue;
        const [thirdToDef, defToThird] = await Promise.all([
          DiplomaticStatesRepo.getStanding(thirdParty.id, defId),
          DiplomaticStatesRepo.getStanding(defId, thirdParty.id),
        ]);
        if (stateFromStanding(thirdToDef) === 'war' || stateFromStanding(defToThird) === 'war') {
          await DiplomaticStatesRepo.modifyStanding(atkId, thirdParty.id, jointAttackBonus());
        }
      }
    }
  }

  for (const { giverId, recipientId, totalPp } of surrenderedPpByPair.values()) {
    const recipientIncome = creditIncomeByPlayer.get(recipientId) ?? 0;
    const delta = standingDeltaFromCredits(ppToCredits(totalPp), recipientIncome);
    if (delta <= 0) continue;
    await DiplomaticStatesRepo.modifyStanding(recipientId, giverId, delta);
    await TreatiesRepo.setStandingImprovedTurn(giverId, recipientId, turnNumber);
  }
}
